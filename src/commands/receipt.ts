import { safeSessionId } from "../core/paths.js";
import { getToplevel } from "../core/git.js";
import { installWatchdog, isExpectedBashOutcome, readHookInput } from "../hooks/adapter.js";
import { classifyCommand, writeReceipt } from "../report/receipt.js";
import { flagValue, safeLogError } from "./shared.js";

/**
 * PostToolUse / PostToolUseFailure hook (fires after every Bash call): record a
 * verification receipt.
 *
 * The outcome is decided by WHICH EVENT FIRED, not by inspecting output:
 * `--ok` is registered on PostToolUse (which fires only after a tool call
 * succeeds) and `--fail` on PostToolUseFailure (only after one fails). We never
 * read stdout, stderr, or an exit code.
 *
 * This runs on the hot path, so it does as little as possible and bails early:
 * classification happens before any git spawn, so an `ls` costs one short-lived
 * Node process and nothing else. Always exits 0.
 */
export async function cmdReceipt(args: readonly string[]): Promise<number> {
  const ok = args.includes("--ok");
  const fail = args.includes("--fail");
  // Ambiguous or missing outcome: record nothing rather than guess. Uncertainty
  // must never be converted into a receipt.
  if (ok === fail) return 0;

  const stopWatchdog = installWatchdog(2000);
  try {
    return await receiptBody(args, ok);
  } finally {
    stopWatchdog();
  }
}

async function receiptBody(args: readonly string[], ok: boolean): Promise<number> {
  const input = await readHookInput();
  if (input.status !== "payload") return 0;
  const hook = input.payload;
  const cwd = hook?.cwd ?? process.cwd();
  try {
    // The matcher should already restrict us to Bash, but never trust that a
    // payload is what we asked for.
    if (!isExpectedBashOutcome(hook, ok) || !hook.command) return 0;

    const classification = classifyCommand(hook.command);
    if (!classification) return 0; // not a verification command: no receipt at all

    const top = await getToplevel(cwd);
    if (!top) return 0;
    const sessionId = safeSessionId(hook.sessionId ?? flagValue(args, "--session") ?? "manual");
    writeReceipt(top, sessionId, classification, {
      succeeded: ok,
      // An interrupted command never reached a verdict; it must not read as a
      // failed test.
      ...(hook.isInterrupt !== undefined ? { interrupted: hook.isInterrupt } : {}),
      // Claude Code's own measurement — we never estimate it ourselves.
      ...(hook.durationMs !== undefined ? { durationMs: hook.durationMs } : {}),
      // Stable identity: makes a re-delivered hook for the same tool call
      // overwrite the same receipt instead of minting a duplicate.
      ...(hook.toolUseId !== undefined ? { toolUseId: hook.toolUseId } : {}),
      shellConfirmed: true,
    });
    return 0;
  } catch (err) {
    await safeLogError(cwd, err);
    return 0; // never break the session
  }
}
