// "Tests passed" is only as good as the tests: flag a green suite when the
// session also modified or deleted existing test files.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isTestPath } from "../src/core/category.js";
import { writeBaseline } from "../src/core/snapshot.js";
import { buildJsonReport } from "../src/report/json.js";
import { writeReceipt } from "../src/report/receipt.js";
import { renderPrReceipt } from "../src/report/render.js";
import { runReport } from "../src/report/run.js";

const SID = "test-files-session";
let dir: string;

function git(args: string[]): void {
  execFileSync("git", args, { cwd: dir, stdio: "pipe" });
}
function passTests(id: string): void {
  writeReceipt(dir, SID, { category: "test", maskedBy: null }, { succeeded: true, toolUseId: id });
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "tb-testfiles-"));
  git(["init"]);
  git(["config", "user.email", "t@t.com"]);
  git(["config", "user.name", "t"]);
  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(join(dir, "src", "oauth.ts"), "export const ok = true;\n");
  writeFileSync(join(dir, "src", "oauth.test.ts"), "expect(ok).toBe(true);\n");
  writeFileSync(join(dir, "src", "math.test.ts"), "expect(1).toBe(1);\n");
  git(["add", "-A"]);
  git(["commit", "-m", "init"]);
  await writeBaseline(dir, SID);
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
});

describe("changed test files", () => {
  it("counts test files regardless of category order", () => {
    expect(isTestPath("src/oauth.test.ts")).toBe(true); // categoryOf says "auth"
    expect(isTestPath("src/oauth.ts")).toBe(false);
  });

  it("warns when tests passed and existing test files were weakened or deleted", async () => {
    writeFileSync(join(dir, "src", "oauth.test.ts"), "// skipped\n");
    rmSync(join(dir, "src", "math.test.ts"));
    passTests("t1");

    const res = await runReport(dir, SID);
    expect(res.oneLine).toMatch(
      /⚠️ Tests passed, but existing test files changed \(1 modified, 1 deleted\)/,
    );
    expect(res.oneLine).toMatch(
      /Next: check the bar wasn't lowered in src\/math\.test\.ts, src\/oauth\.test\.ts/,
    );
    expect(res.markdown).toContain("`src/math.test.ts` (deleted), `src/oauth.test.ts` (modified)");
    expect(buildJsonReport(res, SID, "now").testFilesChanged).toEqual({
      modified: ["src/oauth.test.ts"],
      deleted: ["src/math.test.ts"],
    });
  });

  it("fits a PR receipt in a few lines without command text or file contents", async () => {
    writeFileSync(join(dir, "src", "oauth.test.ts"), "// skipped\n");
    writeFileSync(join(dir, ".env"), "SECRET=hunter2\n");
    passTests("t1");
    const res = await runReport(dir, SID);
    const pr = renderPrReceipt(
      res.session!,
      res.completion,
      res.namedCheckResults,
      res.sessionReceipts,
    );
    expect(pr.trimEnd().split("\n").length).toBeLessThanOrEqual(10);
    expect(pr).toMatch(/Files:\*\* 2 files changed \(1 added, 1 modified\)/);
    expect(pr).toMatch(/Sensitive paths changed\*\* \(contents not shown\): `\.env`/);
    expect(pr).toMatch(
      /Existing test files changed while tests passed:\*\* `src\/oauth\.test\.ts`/,
    );
    expect(pr).not.toContain("hunter2");
    expect(pr).not.toContain("skipped");
  });

  it("stays quiet for added tests, or when no test passed", async () => {
    writeFileSync(join(dir, "src", "new.test.ts"), "expect(2).toBe(2);\n");
    passTests("t1");
    const added = await runReport(dir, SID);
    expect(added.oneLine).not.toMatch(/existing test files changed/);
    expect(buildJsonReport(added, SID, "now").testFilesChanged).toBeUndefined();

    writeFileSync(join(dir, "src", "math.test.ts"), "// gone\n");
    rmSync(join(dir, ".techybara", "sessions", SID, "receipts"), { recursive: true, force: true });
    const noPass = await runReport(dir, SID);
    expect(noPass.oneLine).not.toMatch(/existing test files changed/);
  });
});
