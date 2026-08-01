import { loadConfig, VERIFICATION_CATEGORIES, writeRequiredChecks } from "../config.js";
import { getToplevel } from "../core/git.js";
import { runReport } from "../report/run.js";
import { buildJsonReport } from "../report/json.js";
import { type VerificationCategory } from "../report/receipt.js";
import { flagValue, invalidFlags, resolveSessionId } from "./shared.js";

export async function cmdContract(args: readonly string[]): Promise<number> {
  const invalid = invalidFlags(args, ["--require"], ["--clear"]);
  if (invalid || (args.includes("--clear") && args.includes("--require"))) {
    process.stderr.write(
      `techybara: usage: techybara contract [--require test,typecheck,... | --clear]\n`,
    );
    return 2;
  }

  const top = await getToplevel(process.cwd());
  if (!top) {
    process.stderr.write(`techybara: not a git repository\n`);
    return 2;
  }

  if (args.length === 0) {
    const required = loadConfig(top).requiredChecks;
    process.stdout.write(
      required.length > 0
        ? `Completion contract requires: ${required.join(", ")}\n`
        : `Completion contract is disabled. Configure it with: techybara contract --require test,typecheck\n`,
    );
    return 0;
  }

  let required: VerificationCategory[] = [];
  if (!args.includes("--clear")) {
    const raw = flagValue(args, "--require") ?? "";
    const values = raw
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if (
      values.length === 0 ||
      values.some((item) => !(VERIFICATION_CATEGORIES as readonly string[]).includes(item))
    ) {
      process.stderr.write(
        `techybara: required checks must be comma-separated values from: ${VERIFICATION_CATEGORIES.join(", ")}\n`,
      );
      return 2;
    }
    required = [...new Set(values)] as VerificationCategory[];
  }

  try {
    writeRequiredChecks(top, required);
  } catch (err) {
    process.stderr.write(`techybara: could not update completion contract: ${String(err)}\n`);
    return 1;
  }

  process.stdout.write(
    required.length > 0
      ? `🦫 Completion contract enabled: ${required.join(", ")}\n`
      : `🦫 Completion contract disabled.\n`,
  );
  return 0;
}

export async function cmdVerify(args: readonly string[]): Promise<number> {
  const invalid = invalidFlags(args, ["--session"], ["--json"]);
  if (invalid) {
    process.stderr.write(`techybara: usage: techybara verify [--json] [--session <id>]\n`);
    return 2;
  }

  const cwd = process.cwd();
  const sessionId = await resolveSessionId(cwd, flagValue(args, "--session"));
  const res = await runReport(cwd, sessionId, new Date(), { persistState: false });
  const json = args.includes("--json");

  if (json) {
    process.stdout.write(
      JSON.stringify(buildJsonReport(res, sessionId, new Date().toISOString(), res.baselineAt), null, 2) +
        "\n",
    );
  }

  if (
    res.status === "not-a-repo" ||
    res.status === "git-unavailable" ||
    res.status === "baseline-missing" ||
    res.status === "concurrent" ||
    !res.completion
  ) {
    if (!json) {
      process.stderr.write(`techybara: cannot evaluate the active session (${res.status})\n`);
    }
    return 2;
  }

  const completion = res.completion;
  if (completion.status === "not-configured") {
    if (!json) {
      process.stderr.write(
        `techybara: completion contract is not configured; run: techybara contract --require test,typecheck\n`,
      );
    }
    return 2;
  }
  if (completion.status === "not-applicable") {
    if (!json) process.stdout.write(`○ Completion contract not applicable — no session changes.\n`);
    return 0;
  }
  if (completion.status === "complete") {
    if (!json) {
      process.stdout.write(`✓ Completion contract complete — ${completion.required.join(", ")}\n`);
    }
    return 0;
  }

  if (!json) {
    const reason = completion.evidencePartial
      ? "evidence is partial"
      : `missing: ${completion.pending.join(", ")}`;
    process.stdout.write(`✗ Completion contract incomplete — ${reason}\n`);
  }
  return 1;
}
