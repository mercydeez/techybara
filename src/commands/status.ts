import { VERSION } from "../version.js";
import { diagnoseHooks } from "../init.js";
import { loadConfigWithStatus } from "../config.js";
import { gitAvailable, getToplevel } from "../core/git.js";
import { selfCliPath } from "./shared.js";

/** Manual diagnostic: can TechyBara run here, and are the hooks healthy? */
export async function cmdStatus(): Promise<number> {
  const cwd = process.cwd();
  const hasGit = await gitAvailable();
  const top = hasGit ? await getToplevel(cwd) : null;

  // Diagnose against the repo top-level: that is where init writes settings and
  // where Claude Code sets ${CLAUDE_PROJECT_DIR}, so a rooted hook resolves the
  // same way status checks it. Fall back to cwd outside a repo.
  const diag = diagnoseHooks(top ?? cwd, selfCliPath());

  const lines: string[] = [`TechyBara ${VERSION}`];
  lines.push(`  git:    ${hasGit ? "available" : "NOT FOUND — TechyBara cannot verify anything"}`);
  lines.push(`  repo:   ${top ?? "not a git repository — hooks will safely no-op"}`);
  const configStatus = top ? loadConfigWithStatus(top) : null;
  if (configStatus?.invalid) {
    lines.push(`  config: unreadable (${configStatus.invalid})`);
    lines.push(`  contract: unknown — config is unreadable, running on defaults`);
  } else {
    const required = configStatus?.config.requiredChecks ?? [];
    lines.push(
      `  contract: ${
        top
          ? required.length > 0
            ? `requires ${required.join(", ")}`
            : "disabled (optional: techybara contract --require test,typecheck)"
          : "not available outside a repository"
      }`,
    );
  }
  if (diag.healthy) {
    const where =
      diag.target.durability === "project-local" ? "project-local, durable" : "external install";
    lines.push(`  hooks:  installed and healthy (${where})`);
  } else if (!diag.installed) {
    lines.push(`  hooks:  not installed (run: techybara init)`);
  } else {
    lines.push(`  hooks:  needs attention:`);
    for (const issue of diag.issues) lines.push(`            • ${issue}`);
  }
  process.stdout.write(lines.join("\n") + "\n");
  return 0;
}
