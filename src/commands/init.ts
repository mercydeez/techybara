import { realpathSync } from "node:fs";
import { resolve as resolvePath } from "node:path";
import { init, uninstall } from "../init.js";
import { getToplevel } from "../core/git.js";
import { selfCliPath } from "./shared.js";

/**
 * True when two paths name the same directory on disk. git normalizes to
 * forward slashes on every platform while process.cwd() uses the OS-native
 * separator, so path.resolve() alone isn't enough — on at least one observed
 * Windows CI runner, git's resolved path and process.cwd()'s also differed in
 * case (e.g. a username segment's casing) for the SAME directory, which a
 * plain string compare (even normalized) treats as different. realpath
 * queries the filesystem for each path's canonical on-disk form, which
 * resolves both the separator and the casing question at once. Falls back to
 * a normalized string compare if either path can't be resolved (should not
 * happen here — both are directories the caller already confirmed exist).
 */
function sameDirectory(a: string, b: string): boolean {
  try {
    return realpathSync.native(a) === realpathSync.native(b);
  } catch {
    return resolvePath(a) === resolvePath(b);
  }
}

/**
 * Resolve where init/uninstall should actually operate: the git repository
 * top-level, not necessarily process.cwd(). Claude Code reads project
 * settings (and sets ${CLAUDE_PROJECT_DIR}) at the repo root, so installing
 * from a subdirectory previously wrote hooks/config somewhere Claude Code
 * would never read — a silent no-op install that reported success. Outside a
 * git repository (or with git unavailable) there is no top-level to resolve
 * to, so cwd is used as-is; TechyBara safely no-ops there regardless.
 */
async function resolveInstallRoot(cwd: string): Promise<string> {
  const top = await getToplevel(cwd);
  if (top && !sameDirectory(top, cwd)) {
    process.stdout.write(`Installing at the repository root: ${top}\n`);
  }
  return top ?? cwd;
}

export async function cmdUninstall(args: readonly string[]): Promise<number> {
  const purge = args.includes("--purge");
  const cwd = await resolveInstallRoot(process.cwd());
  const result = uninstall({ cwd, purge });
  if (result.error) {
    process.stderr.write(`techybara: ${result.error}\n`);
    return 1;
  }
  process.stdout.write(`TechyBara uninstall:\n`);
  for (const change of result.changes) {
    process.stdout.write(`  • ${change}\n`);
  }
  return 0;
}

export async function cmdInit(args: readonly string[]): Promise<number> {
  const dryRun = args.includes("--dry-run");
  const cwd = await resolveInstallRoot(process.cwd());
  const result = init({
    cwd,
    cliPath: selfCliPath(),
    dryRun,
    contract: !args.includes("--no-contract"),
  });

  if (result.error) {
    process.stderr.write(`techybara: ${result.error}\n`);
    return 1;
  }

  const header = dryRun ? "Would make the following changes:" : "TechyBara installed:";
  process.stdout.write(`${header}\n`);
  for (const change of result.changes) {
    process.stdout.write(`  • ${change}\n`);
  }
  for (const warning of result.warnings) {
    process.stdout.write(`\n⚠️  ${warning}\n`);
  }
  if (dryRun) {
    process.stdout.write(`\nRe-run without --dry-run to apply.\n`);
  } else {
    process.stdout.write(`\n🦫 Done. TechyBara will report changes after each Claude Code turn.\n`);
    process.stdout.write(
      result.contractCommand
        ? `After changing files, Claude must pass \`${result.contractCommand}\` via \`techybara run tests\` before it finishes.\n` +
            `Report-only instead: set "enforce": false in .techybara/config.json.\n`
        : `Optional completion gate: techybara contract --require test,typecheck\n`,
    );
  }
  return 0;
}
