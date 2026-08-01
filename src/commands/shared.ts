// Small helpers shared across command modules — argv parsing, session
// resolution, and the best-effort error log. Not under core/ because these
// are CLI-specific (process.stdout/stderr, argv shape), not agent-agnostic.
import { appendFileSync, existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { assertSafeStatePath, ensureSafeStateDirectory, truncateUtf8 } from "../core/fsutil.js";
import { errorLogPath, safeSessionId, stateDir } from "../core/paths.js";
import { readActiveSession } from "../core/session.js";
import { getToplevel } from "../core/git.js";

export function flagValue(args: readonly string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : undefined;
}

export function invalidFlags(
  args: readonly string[],
  valueFlags: readonly string[],
  booleanFlags: readonly string[],
): string | null {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (booleanFlags.includes(arg)) continue;
    if (valueFlags.includes(arg)) {
      if (i + 1 >= args.length || args[i + 1]!.startsWith("--")) return arg;
      i++;
      continue;
    }
    return arg;
  }
  return null;
}

const MAX_ERROR_LOG_BYTES = 64 * 1024;
const MAX_ERROR_MESSAGE_BYTES = 2 * 1024;

/** Best-effort, repo-rooted, bounded error log; never throws. */
export async function safeLogError(cwd: string, err: unknown): Promise<void> {
  try {
    const top = await getToplevel(cwd);
    if (!top) return;
    const dir = stateDir(top);
    const path = errorLogPath(top);
    ensureSafeStateDirectory(top, dir);
    assertSafeStatePath(top, path);

    const currentBytes = existsSync(path) ? statSync(path).size : 0;
    if (currentBytes >= MAX_ERROR_LOG_BYTES) return;
    const message = truncateUtf8(String(err).replace(/[\r\n]+/g, " "), MAX_ERROR_MESSAGE_BYTES);
    const line = `${new Date().toISOString()} ${message}\n`;
    appendFileSync(path, truncateUtf8(line, MAX_ERROR_LOG_BYTES - currentBytes), "utf8");
  } catch {
    // give up silently — logging must never break a session
  }
}

export async function resolveSessionId(cwd: string, explicit?: string): Promise<string> {
  if (explicit) return safeSessionId(explicit);
  const top = await getToplevel(cwd);
  return top ? (readActiveSession(top) ?? "manual") : "manual";
}

/** Absolute path to this CLI's entrypoint (dist/cli.js), for writing hook commands. */
export function selfCliPath(): string {
  return fileURLToPath(new URL("../cli.js", import.meta.url));
}
