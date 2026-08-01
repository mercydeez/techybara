#!/usr/bin/env node
import { VERSION } from "./version.js";
import { cmdInit, cmdUninstall } from "./commands/init.js";
import { cmdSnapshot, cmdReport } from "./commands/report.js";
import { cmdReceipt } from "./commands/receipt.js";
import { cmdContract, cmdVerify } from "./commands/contract.js";
import { cmdRun, cmdNext } from "./commands/check.js";
import { cmdTask } from "./commands/task.js";
import { cmdStatus } from "./commands/status.js";

const USAGE = `techybara ${VERSION} — see what a Claude Code session actually changed.

Usage:
  techybara init [--dry-run]     Install TechyBara hooks into this project's .claude/settings.json
  techybara uninstall [--purge]  Remove TechyBara hooks (--purge also deletes .techybara/ state)
  techybara snapshot             Capture a baseline of the working tree (run by the SessionStart hook)
  techybara report [--hook]      Show what changed since the baseline (run by the Stop hook)
  techybara report --json        Same, as machine-readable JSON on stdout (for agents and CI)
  techybara receipt --ok|--fail  Record an observed verification (run by the PostToolUse hooks)
  techybara contract [options]   Configure required evidence (test, typecheck, lint, build, format, package)
  techybara verify [--json]      Check the active session contract; exits 1 when incomplete
  techybara run <check-id>       Run one named check (from .techybara/config.json "checks") and record scoped evidence
  techybara next [--json]        Show which named checks are fresh vs. stale/failed/unknown/missing/partial
  techybara task start …         Start a Scope Guard task with approved path rules (--allow/--review/--deny)
  techybara task status [--json] Show the active task and its rules
  techybara status               Explain whether TechyBara can run here (git present, in a repo, etc.)

Flags:
  -h, --help       Show this help
  -v, --version    Show version

TechyBara is local-first and never makes network calls.`;

type CommandName =
  | "init"
  | "uninstall"
  | "snapshot"
  | "report"
  | "receipt"
  | "contract"
  | "verify"
  | "run"
  | "next"
  | "task"
  | "status";

const COMMANDS: readonly CommandName[] = [
  "init",
  "uninstall",
  "snapshot",
  "report",
  "receipt",
  "contract",
  "verify",
  "run",
  "next",
  "task",
  "status",
];

function isCommand(value: string | undefined): value is CommandName {
  return value !== undefined && (COMMANDS as readonly string[]).includes(value);
}

export async function run(argv: readonly string[]): Promise<number> {
  const first = argv[0];

  if (first === undefined || first === "-h" || first === "--help" || first === "help") {
    process.stdout.write(USAGE + "\n");
    return 0;
  }

  if (first === "-v" || first === "--version" || first === "version") {
    process.stdout.write(VERSION + "\n");
    return 0;
  }

  if (!isCommand(first)) {
    process.stderr.write(`techybara: unknown command "${first}"\n\n${USAGE}\n`);
    return 2;
  }

  const rest = argv.slice(1);

  switch (first) {
    case "init":
      return cmdInit(rest);
    case "uninstall":
      return cmdUninstall(rest);
    case "snapshot":
      return cmdSnapshot(rest);
    case "report":
      return cmdReport(rest);
    case "receipt":
      return cmdReceipt(rest);
    case "contract":
      return cmdContract(rest);
    case "verify":
      return cmdVerify(rest);
    case "run":
      return cmdRun(rest);
    case "next":
      return cmdNext(rest);
    case "task":
      return cmdTask(rest);
    case "status":
      return cmdStatus();
  }
}

// Only auto-run when invoked as the CLI entrypoint, so tests can import run().
const invokedPath = process.argv[1] ? process.argv[1].replace(/\\/g, "/") : "";
if (invokedPath.endsWith("/cli.js") || invokedPath.endsWith("/dist/cli.js")) {
  run(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((err) => {
      process.stderr.write(`techybara: unexpected error: ${String(err)}\n`);
      process.exit(1);
    });
}
