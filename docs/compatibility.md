# Compatibility

## Supported today (verified by CI)

`.github/workflows/ci.yml` runs the `test` job on a 3 OS × 4 Node matrix:

| | ubuntu-latest | windows-latest | macos-latest |
|---|---|---|---|
| Node 18.3.0 (documented floor) | tested | tested | tested |
| Node 18.x | tested | tested | tested |
| Node 20.x | tested | tested | tested |
| Node 22.x | tested | tested | tested |

`package-verify` (tarball inspection) runs on ubuntu + Node 22 only. `dogfood` (real
packaged install + hook drive) runs on ubuntu-latest and windows-latest, Node 22 only — no
macOS dogfood job exists. `package.json`'s `engines.node` is `>=18.3.0`.

Git is a hard runtime requirement (`gitAvailable()` is checked by `techybara status`;
outside a git repository, hooks are documented to safely no-op rather than error).

## Not yet measured or claimed

- No documented minimum git version. `core/git.ts` uses `git status --porcelain=v2`
  (added in git 2.11) and `-z --no-renames`; no CI job pins or varies the git version.
- No support matrix for shells beyond what `docs/shells.md` documents (POSIX-shape source
  shells only; `cmd.exe`/PowerShell as the *source* shell of a Bash tool call are
  explicitly unsupported — see that file for the exact behavior table).
- No claim about repository size limits beyond the documented walk/manifest caps (see
  `performance.md` — caps exist, but no benchmark has measured behavior at scale).
- No monorepo-specific testing. Nothing in the test suite exercises a repo with multiple
  independent `package.json`s or Nx/Turborepo-style structure.

## Backward compatibility rules in effect

- On-disk schema versions (`SNAPSHOT_VERSION`, `CHECKPOINT_VERSION`, `EVIDENCE_VERSION`,
  `CONTRACT_STATE_VERSION`, `ACTIVE_SESSION_VERSION`, `TASK_VERSION`) are checked on read;
  a version mismatch is treated as absent/corrupt state, never silently coerced.
- `report --json`'s `schemaVersion` (currently `1`, see `docs/report-schema.md`) is
  independent of the npm package version and only changes on an incompatible shape
  change; additive optional fields may appear within the same version.
- `init` is idempotent and upgrades legacy shell-form hooks in place
  (`hook-durability.test.ts` covers this extensively) rather than requiring a manual
  migration step.

## Adapter compatibility

Exactly one adapter exists (Claude Code). There is no capability-declaration mechanism
yet — see `adapter-contract.md` for the target shape and why it doesn't exist until a
second adapter proves it's the right shape.
