import { safeSessionId } from "../core/paths.js";
import { writeBaseline } from "../core/snapshot.js";
import { writeActiveSession } from "../core/session.js";
import { emitBlock, emitSystemMessage, installWatchdog, readHookInput } from "../hooks/adapter.js";
import { runReport } from "../report/run.js";
import { buildJsonError, buildJsonReport } from "../report/json.js";
import { renderBlockReason, renderPrReceipt } from "../report/render.js";
import { flagValue, resolveSessionId, safeLogError, selfCliPath } from "./shared.js";

/** How Claude should invoke this exact install: works for local, global and linked installs alike. */
function selfInvocation(): string {
  return `node "${selfCliPath().replace(/\\/g, "/")}"`;
}

/**
 * SessionStart hook: capture the baseline. Reads the session id + cwd from the
 * hook payload on stdin (falling back to argv for manual runs). Always exits 0.
 */
export async function cmdSnapshot(args: readonly string[]): Promise<number> {
  const stopWatchdog = installWatchdog(5000);
  try {
    return await snapshotBody(args);
  } finally {
    stopWatchdog();
  }
}

async function snapshotBody(args: readonly string[]): Promise<number> {
  const input = await readHookInput();
  if (input.status === "rejected") return 0;
  const hook = input.status === "payload" ? input.payload : null;
  const isHook = hook !== null || args.includes("--hook");
  const cwd = hook?.cwd ?? process.cwd();
  try {
    const sessionId = safeSessionId(hook?.sessionId ?? flagValue(args, "--session") ?? "manual");
    const outcome = await writeBaseline(cwd, sessionId);
    if (outcome.status !== "not-a-repo") writeActiveSession(outcome.top, sessionId);
    if (!isHook) {
      switch (outcome.status) {
        case "written": {
          const n = Object.keys(outcome.snapshot.entries).length;
          const suffix = outcome.snapshot.degraded ? " (status-only, caps hit)" : "";
          process.stderr.write(`🦫 baseline captured: ${n} changed file(s) vs HEAD${suffix}\n`);
          break;
        }
        case "exists":
          process.stderr.write(`🦫 baseline already exists for this session (kept)\n`);
          break;
        case "not-a-repo":
          process.stderr.write(`techybara: not a git repository; nothing to snapshot\n`);
          break;
      }
    }
    return 0;
  } catch (err) {
    await safeLogError(cwd, err);
    return 0; // never break the session
  }
}

/**
 * Stop hook (fires every turn): report what changed since the baseline. Emits a
 * compact systemMessage only when something changed since the last report. When
 * the turn changed files and an enforced contract is unmet, it instead returns a
 * JSON block decision (once per stop — see emitBlock) so Claude runs the checks.
 * Always exits 0 — never 2.
 */
export async function cmdReport(args: readonly string[]): Promise<number> {
  const json = args.includes("--json");

  // `--hook` emits a systemMessage on stdout; `--json` owns stdout. Refusing is
  // better than silently letting one corrupt the other.
  if (json && args.includes("--hook")) {
    process.stderr.write(`techybara: --json cannot be combined with --hook\n`);
    return 2;
  }
  if (args.includes("--pr") && (json || args.includes("--hook"))) {
    process.stderr.write(`techybara: --pr cannot be combined with --json or --hook\n`);
    return 2;
  }
  const sessionIdForTimeout = safeSessionId(flagValue(args, "--session") ?? "manual");
  // A timeout must still produce a parseable answer on the channel the caller is
  // listening to. In --json mode a systemMessage would corrupt the document, and
  // exiting silently would hand a consumer empty stdout with a success code —
  // indistinguishable from "nothing to report". Emit an error document instead,
  // and exit non-zero: `--json` is never a hook (we reject --hook above), so a
  // non-zero exit cannot disrupt a session.
  const stopWatchdog = installWatchdog(
    5000,
    json
      ? () =>
          process.stdout.write(
            JSON.stringify(
              buildJsonError(
                sessionIdForTimeout,
                new Date().toISOString(),
                "timed out after 5000ms; the report is incomplete",
              ),
              null,
              2,
            ) + "\n",
          )
      : () => emitSystemMessage("🦫 ⚠️ TechyBara timed out and could not verify this turn."),
    json ? 1 : 0,
  );
  try {
    return await reportBody(args, json);
  } finally {
    stopWatchdog();
  }
}

async function reportBody(args: readonly string[], json: boolean): Promise<number> {
  const input = args.includes("--hook") ? await readHookInput() : ({ status: "empty" } as const);
  const fallbackSessionId = safeSessionId(flagValue(args, "--session") ?? "manual");
  if (input.status === "rejected") {
    const message = `hook input rejected: ${input.reason}`;
    if (json) {
      process.stdout.write(
        JSON.stringify(buildJsonError(fallbackSessionId, new Date().toISOString(), message), null, 2) +
          "\n",
      );
      return 1;
    }
    if (args.includes("--hook")) {
      emitSystemMessage("🦫 ⚠️ TechyBara rejected invalid hook input and could not verify this turn.");
      return 0;
    }
    process.stderr.write(`techybara: ${message}\n`);
    return 2;
  }
  const hook = input.status === "payload" ? input.payload : null;
  const isHook = !json && (hook !== null || args.includes("--hook"));
  const cwd = hook?.cwd ?? process.cwd();
  const sessionId = hook?.sessionId
    ? safeSessionId(hook.sessionId)
    : await resolveSessionId(cwd, flagValue(args, "--session"));
  try {
    // Manual runs are read-only w.r.t. suppression state: a user debugging with
    // `techybara report` must not silence the next automatic hook banner, or
    // consume a turn that the real Stop hook should see.
    const res = await runReport(cwd, sessionId, new Date(), { persistState: isHook });

    if (json) {
      const doc = buildJsonReport(res, sessionId, new Date().toISOString(), res.baselineAt);
      process.stdout.write(JSON.stringify(doc, null, 2) + "\n");
      return 0;
    }

    if (isHook) {
      const block =
        res.enforce && !hook?.stopHookActive
          ? renderBlockReason(res.turn, res.completion, res.namedCheckResults, selfInvocation())
          : null;
      if (block) {
        emitBlock(block, res.oneLine);
        return 0;
      }
      if (res.status === "reported" && res.oneLine) {
        emitSystemMessage(res.oneLine);
      } else if (res.status === "baseline-missing") {
        // A lost/corrupt baseline means earlier session changes may go
        // unreported. Say so rather than silently starting over.
        emitSystemMessage(
          "🦫 ⚠️ Session baseline was missing or unreadable — re-established now. Changes made before this point may not be reported.",
        );
      } else if (res.status === "git-unavailable") {
        // Without git nothing can be verified. Silence here would be read as
        // "nothing changed" for the rest of the session.
        emitSystemMessage(
          "🦫 ⚠️ git could not be run — TechyBara cannot verify anything in this session. Run `techybara status`.",
        );
      }
      // every other status (including not-a-repo) is silent by design
      return 0;
    }

    // Manual invocation: print the full report for a human.
    switch (res.status) {
      case "not-a-repo":
        process.stderr.write(`techybara: not a git repository\n`);
        break;
      case "git-unavailable":
        process.stderr.write(`techybara: git could not be run — TechyBara cannot verify anything here\n`);
        break;
      case "baseline-missing":
        process.stderr.write(`techybara: no baseline for this session yet (re-established now)\n`);
        break;
      default:
        if (args.includes("--pr") && res.session) {
          process.stdout.write(
            renderPrReceipt(res.session, res.completion, res.namedCheckResults, res.sessionReceipts),
          );
        } else if (res.markdown) {
          process.stdout.write(res.markdown);
        }
    }
    return 0;
  } catch (err) {
    await safeLogError(cwd, err);
    if (json) {
      // A JSON consumer must never get empty stdout and a zero exit. Emit a
      // valid error document on stdout, diagnostics on stderr.
      process.stderr.write(`techybara: ${String(err)}\n`);
      process.stdout.write(
        JSON.stringify(buildJsonError(sessionId, new Date().toISOString(), String(err)), null, 2) + "\n",
      );
      return 1;
    }
    if (isHook) {
      // Don't fail silently: tell the user this turn wasn't verified.
      emitSystemMessage("🦫 ⚠️ TechyBara could not verify this turn. Run `techybara status`.");
    }
    return 0; // never break the session
  }
}
