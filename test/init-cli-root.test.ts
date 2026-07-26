// P1-3: `techybara init`/`uninstall` must resolve the git repository
// top-level, not process.cwd() — Claude Code reads project settings (and
// sets ${CLAUDE_PROJECT_DIR}) at the repo root, so installing from a
// subdirectory previously wrote hooks/config somewhere never read, silently
// reporting success. See docs/roadmap.md P1-3.
//
// General hook-content idempotency (dedup, upgrade, unrelated-hook
// preservation) is already covered exhaustively by test/hook-durability.test.ts
// and test/init.test.ts, both of which call init()/uninstall() directly with a
// controlled `techybara/dist/cli.js`-shaped cliPath. This file only tests the
// NEW concern — which directory gets used — via the real CLI dispatch (run()),
// where cliPath is whatever selfCliPath() resolves to for the running process.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { init } from "../src/init.js";
import { run } from "../src/cli.js";

const FAKE_DIST_CLI = "C:/somewhere/techybara/dist/cli.js";

let dir: string;
let previousCwd: string;

function git(args: string[]): void {
  execFileSync("git", args, { cwd: dir, stdio: "pipe" });
}

async function capture(fn: () => Promise<number>): Promise<{ code: number; out: string }> {
  const chunks: string[] = [];
  const orig = process.stdout.write.bind(process.stdout);
  (process.stdout.write as unknown) = (chunk: string) => {
    chunks.push(String(chunk));
    return true;
  };
  try {
    const code = await fn();
    return { code, out: chunks.join("") };
  } finally {
    process.stdout.write = orig;
  }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tb-init-root-"));
  git(["init"]);
  git(["config", "user.email", "t@t.com"]);
  git(["config", "user.name", "t"]);
  mkdirSync(join(dir, "sub", "deeper"), { recursive: true });
  writeFileSync(join(dir, "README.md"), "hello\n");
  execFileSync("git", ["add", "-A"], { cwd: dir, stdio: "pipe" });
  execFileSync(
    "git",
    ["-c", "user.email=t@t.com", "-c", "user.name=t", "commit", "-m", "init"],
    { cwd: dir, stdio: "pipe" },
  );
  previousCwd = process.cwd();
});
afterEach(() => {
  process.chdir(previousCwd);
  rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
});

describe("techybara init from a subdirectory installs at the repository root", () => {
  it("writes .claude/settings.json and .techybara/config.json at the root, not the subdirectory", async () => {
    process.chdir(join(dir, "sub", "deeper"));
    const result = await capture(() => run(["init"]));
    expect(result.code).toBe(0);
    expect(result.out).toMatch(/Installing at the repository root/);

    expect(existsSync(join(dir, ".claude", "settings.json"))).toBe(true);
    expect(existsSync(join(dir, ".techybara", "config.json"))).toBe(true);
    expect(existsSync(join(dir, "sub", "deeper", ".claude"))).toBe(false);
    expect(existsSync(join(dir, "sub", ".claude"))).toBe(false);

    const settings = JSON.parse(readFileSync(join(dir, ".claude", "settings.json"), "utf8"));
    expect(settings.hooks.SessionStart).toBeDefined();
    expect(settings.hooks.Stop).toBeDefined();
  });

  it("does not print the root note when already run from the repository root", async () => {
    process.chdir(dir);
    const result = await capture(() => run(["init"]));
    expect(result.code).toBe(0);
    expect(result.out).not.toMatch(/Installing at the repository root/);
    expect(existsSync(join(dir, ".claude", "settings.json"))).toBe(true);
  });

  it("uninstall from a subdirectory removes the hooks actually installed at the root", async () => {
    // Seed the root's settings.json directly (a proper dist-shaped cliPath,
    // matching hook-durability.test.ts's convention), independent of whatever
    // selfCliPath() resolves to for this test process.
    const seeded = init({ cwd: dir, cliPath: FAKE_DIST_CLI, dryRun: false });
    expect(seeded.wrote).toBe(true);
    const before = JSON.parse(readFileSync(join(dir, ".claude", "settings.json"), "utf8"));
    expect(before.hooks.SessionStart).toHaveLength(1);

    process.chdir(join(dir, "sub", "deeper"));
    const result = await capture(() => run(["uninstall"]));
    expect(result.code).toBe(0);
    expect(result.out).toMatch(/Installing at the repository root/);

    const after = JSON.parse(readFileSync(join(dir, ".claude", "settings.json"), "utf8"));
    expect(after.hooks?.SessionStart ?? []).toEqual([]);
    expect(after.hooks?.Stop ?? []).toEqual([]);
  });

  it("never scatters .claude/.techybara across multiple subdirectories of the same repo", async () => {
    process.chdir(join(dir, "sub"));
    await capture(() => run(["init"]));
    process.chdir(join(dir, "sub", "deeper"));
    await capture(() => run(["init"]));

    expect(existsSync(join(dir, ".claude", "settings.json"))).toBe(true);
    expect(existsSync(join(dir, "sub", ".claude"))).toBe(false);
    expect(existsSync(join(dir, "sub", "deeper", ".claude"))).toBe(false);
    const settings = JSON.parse(readFileSync(join(dir, ".claude", "settings.json"), "utf8"));
    expect(settings.hooks.SessionStart.length).toBeGreaterThan(0);
  });
});
