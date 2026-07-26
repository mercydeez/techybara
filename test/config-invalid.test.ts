// P0-2: a config.json that exists but fails to parse/validate must be visibly
// "invalid", not silently indistinguishable from "no config file at all". See
// docs/roadmap.md P0-2 and docs/decisions/README.md.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  loadCheckDefinitions,
  loadConfig,
  loadConfigWithStatus,
  readConfigDocument,
} from "../src/config.js";
import { run } from "../src/cli.js";
import { writeBaseline } from "../src/core/snapshot.js";
import { runReport } from "../src/report/run.js";

let dir: string;
let previousCwd: string;

function git(args: string[]): void {
  execFileSync("git", args, { cwd: dir, stdio: "pipe" });
}
function commit(msg: string): void {
  git(["add", "-A"]);
  execFileSync("git", ["-c", "user.email=t@t.com", "-c", "user.name=t", "commit", "-m", msg], {
    cwd: dir,
    stdio: "pipe",
  });
}
function writeRawConfig(content: string): void {
  mkdirSync(join(dir, ".techybara"), { recursive: true });
  writeFileSync(join(dir, ".techybara", "config.json"), content);
}
async function capture(fn: () => Promise<number>): Promise<{ code: number; out: string; err: string }> {
  const outChunks: string[] = [];
  const errChunks: string[] = [];
  const origOut = process.stdout.write.bind(process.stdout);
  const origErr = process.stderr.write.bind(process.stderr);
  (process.stdout.write as unknown) = (chunk: string) => {
    outChunks.push(String(chunk));
    return true;
  };
  (process.stderr.write as unknown) = (chunk: string) => {
    errChunks.push(String(chunk));
    return true;
  };
  try {
    const code = await fn();
    return { code, out: outChunks.join(""), err: errChunks.join("") };
  } finally {
    process.stdout.write = origOut;
    process.stderr.write = origErr;
  }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tb-config-invalid-"));
  git(["init"]);
  git(["config", "user.email", "t@t.com"]);
  git(["config", "user.name", "t"]);
  writeFileSync(join(dir, "app.ts"), "export const value = 1;\n");
  commit("init");
  previousCwd = process.cwd();
  process.chdir(dir);
});
afterEach(() => {
  process.chdir(previousCwd);
  rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
});

describe("readConfigDocument", () => {
  it("reports absent for no config file", () => {
    expect(readConfigDocument(dir)).toEqual({ kind: "absent" });
  });

  it("reports invalid for malformed JSON, distinct from absent", () => {
    writeRawConfig("{ not json");
    const doc = readConfigDocument(dir);
    expect(doc.kind).toBe("invalid");
    if (doc.kind === "invalid") expect(doc.reason).toMatch(/not valid JSON/);
  });

  it("reports invalid for a non-object JSON document", () => {
    writeRawConfig(JSON.stringify([1, 2, 3]));
    expect(readConfigDocument(dir).kind).toBe("invalid");
    writeRawConfig(JSON.stringify("just a string"));
    expect(readConfigDocument(dir).kind).toBe("invalid");
  });

  it("reports invalid for an oversized config file", () => {
    const huge = JSON.stringify({ note: "x".repeat(300 * 1024) });
    writeRawConfig(huge);
    const doc = readConfigDocument(dir);
    expect(doc.kind).toBe("invalid");
    if (doc.kind === "invalid") expect(doc.reason).toMatch(/exceeds/);
  });

  it("reports ok for a valid object, even with unknown extra keys", () => {
    writeRawConfig(JSON.stringify({ someFutureOption: true }));
    expect(readConfigDocument(dir).kind).toBe("ok");
  });
});

describe("loadConfig / loadConfigWithStatus never throw and fall back to defaults", () => {
  it("falls back to defaults with invalid=null when no config file exists", () => {
    const { config, invalid } = loadConfigWithStatus(dir);
    expect(invalid).toBeNull();
    expect(config.requiredChecks).toEqual([]);
  });

  it("falls back to defaults but reports invalid for malformed JSON", () => {
    writeRawConfig("{ broken");
    const { config, invalid } = loadConfigWithStatus(dir);
    expect(invalid).toMatch(/not valid JSON/);
    expect(config.protectedPaths.length).toBeGreaterThan(0); // defaults, not empty
  });

  it("loadConfig (legacy thin wrapper) still never throws and still returns defaults", () => {
    writeRawConfig("{ broken");
    expect(() => loadConfig(dir)).not.toThrow();
    expect(loadConfig(dir).requiredChecks).toEqual([]);
  });

  it("a valid config with unknown extra keys parses normally, no invalid flag", () => {
    writeRawConfig(JSON.stringify({ maxFiles: 9, futureOption: { keep: true } }));
    const { config, invalid } = loadConfigWithStatus(dir);
    expect(invalid).toBeNull();
    expect(config.maxFiles).toBe(9);
  });
});

describe("loadCheckDefinitions surfaces a document-level issue on invalid config", () => {
  it("returns no checks and no issues when config is simply absent", () => {
    expect(loadCheckDefinitions(dir)).toEqual({ checks: [], issues: [] });
  });

  it("returns a document-level issue (not silently empty) for malformed JSON", () => {
    writeRawConfig("not json");
    const { checks, issues } = loadCheckDefinitions(dir);
    expect(checks).toEqual([]);
    expect(issues.length).toBe(1);
    expect(issues[0]!.id).toBe("<config>");
    expect(issues[0]!.issue).toMatch(/not valid JSON/);
  });

  it("never throws even when the config is malformed", () => {
    expect(() => loadCheckDefinitions(dir)).not.toThrow();
    writeRawConfig("not json");
    expect(() => loadCheckDefinitions(dir)).not.toThrow();
  });
});

describe("techybara next surfaces invalid config instead of implying verified", () => {
  it("exits 0 and says 'no named checks configured' when config is simply absent", async () => {
    const result = await capture(() => run(["next"]));
    expect(result.code).toBe(0);
    expect(result.out).toMatch(/No named checks configured/);
  });

  it("exits 1, not 0, when config.json is malformed — never implies verified", async () => {
    writeRawConfig("{ not json");
    const result = await capture(() => run(["next"]));
    expect(result.code).toBe(1);
    expect(result.out).not.toMatch(/No named checks configured/);
  });

  it("--json reports the document-level issue as a partial check entry", async () => {
    writeRawConfig("{ not json");
    const result = await capture(() => run(["next", "--json"]));
    const doc = JSON.parse(result.out);
    expect(doc.ready).toBe(false);
    const entry = doc.checks.find((c: { checkId: string }) => c.checkId === "<config>");
    expect(entry).toBeDefined();
    expect(entry.state).toBe("partial");
  });
});

describe("techybara status reports unreadable config distinctly from disabled", () => {
  it("says 'disabled' when there is simply no requiredChecks configuration", async () => {
    const result = await capture(() => run(["status"]));
    expect(result.out).toMatch(/contract: disabled/);
    expect(result.out).not.toMatch(/config: unreadable/);
  });

  it("says 'config: unreadable' and does not claim 'disabled' when config is malformed", async () => {
    writeRawConfig("{ not json");
    const result = await capture(() => run(["status"]));
    expect(result.out).toMatch(/config: unreadable/);
    expect(result.out).not.toMatch(/contract: disabled/);
  });
});

describe("the Stop-hook report marks the turn partial on invalid config", () => {
  it("stays a normal, non-degraded report when config is valid", async () => {
    await writeBaseline(dir, "sid-valid");
    writeFileSync(join(dir, "app.ts"), "export const value = 2;\n");
    const result = await runReport(dir, "sid-valid");
    expect(result.turn?.degraded).toBe(false);
    expect(result.oneLine).not.toMatch(/Partial report/);
  });

  it("marks the turn and session degraded, and names the file, when config.json is malformed", async () => {
    await writeBaseline(dir, "sid-invalid");
    writeRawConfig("{ not json");
    // Even with zero file changes this turn, a broken config must still surface —
    // partial evidence is reportable on its own, not only alongside a file change.
    const result = await runReport(dir, "sid-invalid");
    expect(result.turn?.degraded).toBe(true);
    expect(result.session?.degraded).toBe(true);
    // The one-liner deliberately stays compact ("review the partial-report
    // notes") — the note naming config.json lives in turn/session.notes and
    // the full markdown report, not the Stop-hook banner itself.
    expect(result.oneLine).toMatch(/Partial report/);
    expect(result.turn?.notes.some((n) => n.includes("config.json"))).toBe(true);
    expect(result.markdown).toMatch(/config\.json/);
  });

  it("falls back to an unconfigured contract but still marks the turn partial when config is broken", async () => {
    // requiredChecks falls back to the default (empty) when config can't be
    // parsed — that fallback isn't new here. What P0-2 adds is that this can
    // no longer look like a quiet, nothing-to-verify turn: it must be visibly
    // partial so a broken config is never mistaken for "no contract configured".
    await writeBaseline(dir, "sid-contract");
    writeFileSync(join(dir, "app.ts"), "export const value = 3;\n");
    writeRawConfig("{ not json");
    const result = await runReport(dir, "sid-contract");
    expect(result.completion?.status).toBe("not-configured");
    expect(result.turn?.degraded).toBe(true);
    expect(result.turn?.notes.some((n) => n.includes("config.json"))).toBe(true);
  });
});
