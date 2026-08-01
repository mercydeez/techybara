// P0-1: a category receipt observed before a same-turn edit must never render
// as an unqualified "green" contract — and named checks, which ARE
// ordering-proof by construction, must actually reopen when their scope
// changes after a pass. See docs/decisions/0002-named-checks-as-contract-primitive.md
// and docs/roadmap.md P0-1.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadCheckDefinitions, writeRequiredChecks } from "../src/config.js";
import { writeBaseline } from "../src/core/snapshot.js";
import { runReport } from "../src/report/run.js";
import { runCheck } from "../src/report/execcheck.js";
import { writeReceipt } from "../src/report/receipt.js";

const SID = "named-check-contract-session";
let dir: string;

function git(args: string[]): void {
  execFileSync("git", args, { cwd: dir, stdio: "pipe" });
}
function commit(message: string): void {
  git(["add", "-A"]);
  execFileSync(
    "git",
    ["-c", "user.email=t@t.com", "-c", "user.name=t", "commit", "-m", message],
    { cwd: dir, stdio: "pipe" },
  );
}
function writeConfig(doc: Record<string, unknown>): void {
  mkdirSync(join(dir, ".techybara"), { recursive: true });
  writeFileSync(join(dir, ".techybara", "config.json"), JSON.stringify(doc, null, 2));
}
function receipt(category: "test", succeeded: boolean, id: string): void {
  writeReceipt(dir, SID, { category, maskedBy: null }, { succeeded, toolUseId: id });
}
const NODE = process.execPath;
const PASS_CMD = `"${NODE}" -e "process.exit(0)"`;

async function runNamedCheck(id: string): Promise<void> {
  const { checks } = loadCheckDefinitions(dir);
  const check = checks.find((c) => c.id === id);
  if (!check) throw new Error(`test setup error: check "${id}" not found`);
  const outcome = await runCheck(dir, SID, check);
  if (outcome.kind !== "executed" || outcome.cliExitCode !== 0) {
    throw new Error(`test setup error: check "${id}" did not pass: ${JSON.stringify(outcome)}`);
  }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tb-named-contract-"));
  git(["init"]);
  git(["config", "user.email", "t@t.com"]);
  git(["config", "user.name", "t"]);
  mkdirSync(join(dir, "backend", "src"), { recursive: true });
  mkdirSync(join(dir, "frontend", "src"), { recursive: true });
  writeFileSync(join(dir, "backend", "src", "app.py"), "x = 1\n");
  writeFileSync(join(dir, "frontend", "src", "App.tsx"), "export const App = 1;\n");
  commit("init");
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
});

describe("P0-1 regression: a category success observed before a same-turn edit is not a hidden green", () => {
  it("still marks 'complete' (unchanged, non-breaking) but labels it 'observed', never an unqualified checkmark", async () => {
    writeRequiredChecks(dir, ["test"]);
    await writeBaseline(dir, SID);

    // The exact repro: test passes, THEN the file is edited, THEN one Stop.
    receipt("test", true, "test-before-edit");
    writeFileSync(join(dir, "app.ts"), "export const value = 2;\n");
    const result = await runReport(dir, SID);

    expect(result.completion?.status).toBe("complete"); // unchanged exit-code behavior
    expect(result.completion?.evidenceStrength).toBe("observed"); // the honesty fix
    expect(result.oneLine).not.toMatch(/✓ complete/);
    expect(result.oneLine).toMatch(/\? observed/);
    expect(result.oneLine).toMatch(/ordering.*unproven/);
    expect(result.oneLine).toMatch(/define named checks for a provable contract/);
    expect(result.markdown).toMatch(/category evidence only/);
  });
});

describe("named-check completion contract: ordering-proof by construction", () => {
  function writeCheckConfig(): void {
    writeConfig({
      requiredChecks: ["backend:test"],
      checks: [
        {
          id: "backend:test",
          category: "test",
          command: PASS_CMD,
          inputs: ["backend/src/**"],
        },
      ],
    });
  }

  it("is incomplete until the named check is run, then complete with evidenceStrength 'exact'", async () => {
    writeCheckConfig();
    await writeBaseline(dir, SID);
    writeFileSync(join(dir, "backend", "src", "app.py"), "x = 2\n");

    const before = await runReport(dir, SID);
    expect(before.completion?.status).toBe("incomplete");
    expect(before.completion?.pending).toEqual(["backend:test"]);
    expect(before.completion?.evidenceStrength).toBe("exact");

    await runNamedCheck("backend:test");
    const after = await runReport(dir, SID);
    expect(after.completion?.status).toBe("complete");
    expect(after.completion?.evidenceStrength).toBe("exact");
    expect(after.oneLine).toMatch(/✓ complete/);
  });

  it("reopens the moment the check's scoped file changes after a pass — the exact case category evidence gets wrong", async () => {
    writeCheckConfig();
    await writeBaseline(dir, SID);
    writeFileSync(join(dir, "backend", "src", "app.py"), "x = 2\n");
    await runNamedCheck("backend:test");
    expect((await runReport(dir, SID)).completion?.status).toBe("complete");

    // Edit the check's own scope AFTER it passed — this must reopen the
    // requirement, unlike the category path's false-green.
    writeFileSync(join(dir, "backend", "src", "app.py"), "x = 3\n");
    const result = await runReport(dir, SID);
    expect(result.completion?.status).toBe("incomplete");
    expect(result.completion?.pending).toEqual(["backend:test"]);
    expect(result.oneLine).toMatch(/backend:test \(stale — backend\/src\/app\.py modified\)/);

    // Re-running clears it again.
    await runNamedCheck("backend:test");
    expect((await runReport(dir, SID)).completion?.status).toBe("complete");
  });

  it("stays fresh (and complete) when an out-of-scope file changes", async () => {
    writeCheckConfig();
    await writeBaseline(dir, SID);
    writeFileSync(join(dir, "backend", "src", "app.py"), "x = 2\n");
    await runNamedCheck("backend:test");
    expect((await runReport(dir, SID)).completion?.status).toBe("complete");

    writeFileSync(join(dir, "frontend", "src", "App.tsx"), "export const App = 2;\n");
    const result = await runReport(dir, SID);
    expect(result.completion?.status).toBe("complete");
    expect(result.completion?.evidenceStrength).toBe("exact");
  });

  it("a mixed contract (one category + one named check) is 'observed', not 'exact'", async () => {
    writeConfig({
      requiredChecks: ["test", "backend:test"],
      checks: [
        { id: "backend:test", category: "test", command: PASS_CMD, inputs: ["backend/src/**"] },
      ],
    });
    await writeBaseline(dir, SID);
    writeFileSync(join(dir, "backend", "src", "app.py"), "x = 2\n");
    await runNamedCheck("backend:test");
    receipt("test", true, "cat-1");

    const result = await runReport(dir, SID);
    expect(result.completion?.status).toBe("complete");
    expect(result.completion?.evidenceStrength).toBe("observed");
  });
});

describe("unresolved required-check ids are never silently dropped", () => {
  it("stays permanently pending and is listed in unresolvedRequirements", async () => {
    writeConfig({ requiredChecks: ["nonexistent:check"], checks: [] });
    await writeBaseline(dir, SID);
    writeFileSync(join(dir, "app.ts"), "export const value = 2;\n");

    const result = await runReport(dir, SID);
    expect(result.completion?.status).toBe("incomplete");
    expect(result.completion?.unresolvedRequirements).toEqual(["nonexistent:check"]);
    expect(result.completion?.pending).toEqual(["nonexistent:check"]);
    expect(result.oneLine).toMatch(/fix unresolved required check id/);
  });

  it("resolves once a matching check is added to config — never requires a code change, just config", async () => {
    writeConfig({ requiredChecks: ["backend:test"], checks: [] });
    await writeBaseline(dir, SID);
    writeFileSync(join(dir, "backend", "src", "app.py"), "x = 2\n");
    const missing = await runReport(dir, SID);
    expect(missing.completion?.unresolvedRequirements).toEqual(["backend:test"]);

    writeConfig({
      requiredChecks: ["backend:test"],
      checks: [
        { id: "backend:test", category: "test", command: PASS_CMD, inputs: ["backend/src/**"] },
      ],
    });
    await runNamedCheck("backend:test");
    const resolved = await runReport(dir, SID);
    expect(resolved.completion?.unresolvedRequirements).toEqual([]);
    expect(resolved.completion?.status).toBe("complete");
  });
});
