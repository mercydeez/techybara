// Enforcement: when a turn changed files and the contract is unmet, the Stop
// hook tells *Claude* what to run (renderBlockReason), not only the user.
// The once-per-stop `stop_hook_active` guard is exercised through the packed
// CLI in scripts/dogfood.mjs; here we pin the decision itself.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { loadCheckDefinitions } from "../src/config.js";
import { writeBaseline } from "../src/core/snapshot.js";
import { readHookInput } from "../src/hooks/adapter.js";
import { init } from "../src/init.js";
import { runCheck } from "../src/report/execcheck.js";
import { writeReceipt } from "../src/report/receipt.js";
import { renderBlockReason } from "../src/report/render.js";
import { runReport, type ReportRunResult } from "../src/report/run.js";

const SID = "enforce-session";
const NODE = process.execPath;
let dir: string;

function git(args: string[]): void {
  execFileSync("git", args, { cwd: dir, stdio: "pipe" });
}
function writeConfig(doc: Record<string, unknown>): void {
  mkdirSync(join(dir, ".techybara"), { recursive: true });
  writeFileSync(join(dir, ".techybara", "config.json"), JSON.stringify(doc, null, 2));
}
const reasonOf = (r: ReportRunResult): string | null =>
  r.enforce ? renderBlockReason(r.turn, r.completion, r.namedCheckResults, "tb") : null;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tb-enforce-"));
  git(["init"]);
  git(["config", "user.email", "t@t.com"]);
  git(["config", "user.name", "t"]);
  writeFileSync(join(dir, "app.ts"), "export const v = 1;\n");
  git(["add", "-A"]);
  git(["commit", "-m", "init"]);
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
});

describe("hook input", () => {
  it("reads stop_hook_active, defaulting to false", async () => {
    const on = await readHookInput(
      100,
      4096,
      Readable.from([JSON.stringify({ stop_hook_active: true })]),
    );
    const off = await readHookInput(100, 4096, Readable.from([JSON.stringify({})]));
    expect(on.status === "payload" && on.payload.stopHookActive).toBe(true);
    expect(off.status === "payload" && off.payload.stopHookActive).toBe(false);
  });
});

describe("renderBlockReason", () => {
  it("sends Claude to run a stale/missing named check, then stays quiet once it is fresh", async () => {
    writeConfig({
      requiredChecks: ["tests"],
      checks: [{ id: "tests", category: "test", command: `"${NODE}" -e "0"`, inputs: ["**/*.ts"] }],
    });
    await writeBaseline(dir, SID);
    writeFileSync(join(dir, "app.ts"), "export const v = 2;\n");

    const first = await runReport(dir, SID);
    const reason = reasonOf(first);
    expect(reason).toMatch(/tests \(missing\): run `tb run tests`/);
    expect(reason).toMatch(/Do not weaken, skip or delete tests/);
    expect(reason).not.toContain(NODE); // the check command is never echoed back

    const check = loadCheckDefinitions(dir).checks[0]!;
    await runCheck(dir, SID, check);
    writeFileSync(join(dir, "app.ts"), "export const v = 3;\n");
    await runCheck(dir, SID, check);
    expect(reasonOf(await runReport(dir, SID))).toBeNull();
  });

  it("explains a piped category run, and never blocks a turn that changed nothing", async () => {
    writeConfig({ requiredChecks: ["test"] });
    await writeBaseline(dir, SID);
    writeFileSync(join(dir, "app.ts"), "export const v = 2;\n");
    writeReceipt(
      dir,
      SID,
      { category: "test", maskedBy: "piped-exit-status" },
      { succeeded: true, toolUseId: "u1" },
    );

    expect(reasonOf(await runReport(dir, SID))).toMatch(
      /test: its exit status could not be trusted/,
    );
    // Next turn: no edits. Still incomplete, but a question-only turn is never sent back.
    const quiet = await runReport(dir, SID);
    expect(quiet.completion?.status).toBe("incomplete");
    expect(reasonOf(quiet)).toBeNull();
  });

  it("does not block for things Claude cannot fix, or when enforcement is off", async () => {
    writeConfig({ requiredChecks: ["no-such-check"] });
    await writeBaseline(dir, SID);
    writeFileSync(join(dir, "app.ts"), "export const v = 2;\n");
    const unresolved = await runReport(dir, SID);
    expect(unresolved.completion?.status).toBe("incomplete");
    expect(reasonOf(unresolved)).toBeNull();

    writeConfig({ requiredChecks: ["test"], enforce: false });
    writeFileSync(join(dir, "app.ts"), "export const v = 3;\n");
    const off = await runReport(dir, SID);
    expect(off.enforce).toBe(false);
    expect(renderBlockReason(off.turn, off.completion, off.namedCheckResults)).not.toBeNull();
  });
});

describe("init sets up the default contract", () => {
  const config = (): any =>
    JSON.parse(readFileSync(join(dir, ".techybara", "config.json"), "utf8"));
  const CLI = "C:/somewhere/techybara/dist/cli.js";

  it("requires the detected npm test command when its scope can be tracked", () => {
    writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { test: "vitest run" } }));
    const res = init({ cwd: dir, cliPath: CLI, dryRun: false });
    expect(res.contractCommand).toBe("npm test");
    expect(config().requiredChecks).toEqual(["tests"]);
    expect(config().checks[0]).toMatchObject({
      id: "tests",
      category: "test",
      command: "npm test",
    });
    // What init writes must load back as a valid named check.
    expect(loadCheckDefinitions(dir)).toMatchObject({ issues: [], checks: [{ id: "tests" }] });
  });

  it("skips the contract with --no-contract and for npm's placeholder script", () => {
    writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { test: "vitest run" } }));
    expect(
      init({ cwd: dir, cliPath: CLI, dryRun: false, contract: false }).contractCommand,
    ).toBeUndefined();
    expect(config().requiredChecks).toEqual([]);
    rmSync(join(dir, ".techybara"), { recursive: true });

    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }),
    );
    expect(init({ cwd: dir, cliPath: CLI, dryRun: false }).contractCommand).toBeUndefined();
  });

  it("detects pytest from conftest.py", () => {
    writeFileSync(join(dir, "conftest.py"), "");
    writeFileSync(join(dir, "test_app.py"), "def test_ok(): pass\n");
    expect(init({ cwd: dir, cliPath: CLI, dryRun: true }).contractCommand).toBe("pytest");
  });
});
