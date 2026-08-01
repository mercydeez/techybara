import { getToplevel, gitAvailable } from "../core/git.js";
import { readActiveTask, startTask } from "../core/task.js";
import { invalidFlags } from "./shared.js";

/** Scope Guard task lifecycle: `task start` and `task status`. */
export async function cmdTask(args: readonly string[]): Promise<number> {
  const sub = args[0];
  if (sub === "start") return cmdTaskStart(args.slice(1));
  if (sub === "status") return cmdTaskStatus(args.slice(1));
  process.stderr.write(
    `techybara: usage: techybara task <start|status>\n` +
      `  task start --title <t> --allow <glob> [--allow …] [--review <glob> …] [--deny <glob> …] [--id <id>] [--force]\n` +
      `  task status [--json]\n`,
  );
  return 2;
}

const TASK_START_USAGE = `techybara: usage: techybara task start --title <t> --allow <glob> [--allow …] [--review <glob> …] [--deny <glob> …] [--id <id>] [--force]\n`;

async function cmdTaskStart(args: readonly string[]): Promise<number> {
  let title: string | undefined;
  let id: string | undefined;
  let force = false;
  const allow: string[] = [];
  const review: string[] = [];
  const deny: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === "--force") {
      force = true;
      continue;
    }
    if (a === "--title" || a === "--id" || a === "--allow" || a === "--review" || a === "--deny") {
      const v = args[i + 1];
      if (v === undefined || v.startsWith("--")) {
        process.stderr.write(TASK_START_USAGE);
        return 2;
      }
      i++;
      if (a === "--title") title = v;
      else if (a === "--id") id = v;
      else if (a === "--allow") allow.push(v);
      else if (a === "--review") review.push(v);
      else deny.push(v);
      continue;
    }
    process.stderr.write(`techybara: unexpected argument "${a}"\n${TASK_START_USAGE}`);
    return 2;
  }

  if (title === undefined) {
    process.stderr.write(TASK_START_USAGE);
    return 2;
  }

  const top = await getToplevel(process.cwd());
  if (!top) {
    process.stderr.write(
      (await gitAvailable())
        ? `techybara: not a git repository\n`
        : `techybara: git could not be run — TechyBara cannot start a task here\n`,
    );
    return 2;
  }

  const result = startTask(top, { title, allow, review, deny, id, force });
  switch (result.kind) {
    case "bad-title":
      process.stderr.write(
        `techybara: --title is required and must be a single line of at most 200 characters\n`,
      );
      return 2;
    case "no-allow":
      process.stderr.write(`techybara: at least one --allow rule is required\n`);
      return 2;
    case "rule-error":
      process.stderr.write(
        `techybara: --${result.error.bucket} "${result.error.glob}" ${result.error.reason}\n`,
      );
      return 2;
    case "active-exists":
      process.stderr.write(
        `techybara: a task is already active (${result.existingId}); use --force to replace it\n`,
      );
      return 2;
    case "id-collision":
      process.stderr.write(
        `techybara: --id "${result.existingId}" is the currently active task; choose a different --id or omit it to replace with a fresh one\n`,
      );
      return 2;
    case "incomplete-capture":
      process.stderr.write(`techybara: could not capture an exact workspace baseline; task not created\n`);
      for (const d of result.capture.diagnostics) process.stderr.write(`  • ${d}\n`);
      return 2;
    case "too-large":
      process.stderr.write(`techybara: the workspace baseline exceeds the size limit; task not created\n`);
      return 2;
    case "storage-error":
      process.stderr.write(`techybara: could not write task state: ${result.message}\n`);
      return 2;
    case "ok": {
      const t = result.task;
      process.stdout.write(`🦫 Task started: ${t.title}\n`);
      process.stdout.write(`  id:       ${t.taskId}\n`);
      process.stdout.write(`  session:  ${t.sessionId}\n`);
      process.stdout.write(
        `  rules:    ${t.rules.allow.length} allow · ${t.rules.review.length} review · ${t.rules.deny.length} deny\n`,
      );
      process.stdout.write(`  baseline: ${t.baseline.filesObserved} files captured (exact)\n`);
      return 0;
    }
  }
}

async function cmdTaskStatus(args: readonly string[]): Promise<number> {
  const invalid = invalidFlags(args, [], ["--json"]);
  if (invalid) {
    process.stderr.write(`techybara: usage: techybara task status [--json]\n`);
    return 2;
  }
  const json = args.includes("--json");

  const top = await getToplevel(process.cwd());
  if (!top) {
    if (json) process.stdout.write(JSON.stringify({ version: 1, active: false }, null, 2) + "\n");
    else process.stderr.write(`techybara: not a git repository\n`);
    return 2;
  }

  const task = readActiveTask(top);
  if (!task) {
    if (json) {
      process.stdout.write(JSON.stringify({ version: 1, active: false }, null, 2) + "\n");
    } else {
      process.stderr.write(
        `techybara: no active task; start one with: techybara task start --title "…" --allow "src/**"\n`,
      );
    }
    return 2;
  }

  if (json) {
    process.stdout.write(JSON.stringify({ version: 1, active: true, task }, null, 2) + "\n");
    return 0;
  }

  process.stdout.write(`🦫 Active task: ${task.title}\n`);
  process.stdout.write(`  id:        ${task.taskId}\n`);
  process.stdout.write(`  session:   ${task.sessionId}\n`);
  process.stdout.write(`  started:   ${task.startedAt}\n`);
  process.stdout.write(`  baseline:  ${task.baseline.filesObserved} files (${task.baseline.quality})\n`);
  for (const g of task.rules.allow) process.stdout.write(`  allow  +   ${g}\n`);
  for (const g of task.rules.review) process.stdout.write(`  review ~   ${g}\n`);
  for (const g of task.rules.deny) process.stdout.write(`  deny   ✗   ${g}\n`);
  return 0;
}
