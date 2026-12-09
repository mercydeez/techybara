# Changelog

All notable changes to TechyBara are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.5.0] - 2026-12-09

### Added
- **The agent now hears about an unmet contract, not just you.** When a turn
  changed files and a required check is still pending, the Stop hook returns
  Claude Code's `{"decision": "block", "reason": …}`: Claude is told which
  checks are missing and what to run (`techybara run tests`, or "re-run without
  the pipe"), and finishes only after that. Bounded: at most once per stop
  (`stop_hook_active`), never on a turn that changed nothing, never for an
  unresolved id or partial evidence, and the reason never carries command
  output. On by default whenever `requiredChecks` is set; `"enforce": false`
  makes it report-only. See `docs/completion-contracts.md#enforcement`.
- **`init` sets up a test contract.** It detects the test command
  (`package.json` `scripts.test`, pytest, `go test ./...`, `cargo test`),
  confirms its file scope can be tracked exactly, and writes a `tests` named
  check plus `"requiredChecks": ["tests"]`. `init --no-contract` skips it.
  Existing configs are never touched.
- **Changed test files are flagged.** When a test passed this session and
  existing test files were modified or deleted, the banner, report and JSON
  (`testFilesChanged`) say so — a green suite only proves the bar that exists
  now. Added tests are not flagged; paths only, contents are never read.
- **`techybara report --pr`** prints a short Markdown receipt for a pull
  request: files by category, required checks, sensitive paths and changed
  test files. `npx techybara report --pr | gh pr create --body-file -`.

### Removed
- `techybara task start|status` (Scope Guard, PR #19). It shipped with no
  command that used it (roadmap P1-7).

## [0.4.1] - 2026-08-01

### Fixed
- **Completion contracts no longer render an unqualified `✓ complete` for
  category-only evidence.** A category requirement (`test`, `typecheck`, …) is
  satisfied by any trustworthy receipt success observed in the turn, with no
  guarantee it ran *after* a later edit in the same turn — `PostToolUse` fires
  only for `Bash`, so there is no lifecycle event to observe `Edit`/`Write`
  ordering against. This was previously invisible: the contract still reports
  `complete` (non-breaking, same exit codes), but now carries an explicit
  `evidenceStrength: "observed"` and the banner reads
  `Contract: ? observed (…) — ordering vs this turn's edits unproven` instead
  of a plain checkmark. See `docs/decisions/0002-named-checks-as-contract-primitive.md`.
- **A `.techybara/config.json` that exists but fails to parse is no longer
  indistinguishable from no config at all.** Previously a malformed config
  silently fell back to defaults with zero indication anything was wrong —
  custom `protectedPaths` stopped applying, `requiredChecks` silently emptied,
  and `techybara next` printed "no named checks configured" and exited `0`.
  Now surfaced as a visible partial report (`techybara status` reports
  `config: unreadable`, `techybara next` exits `1`). See
  `docs/roadmap.md` P0-2.
- `npm run verify-pack`'s required-dist-file list now covers the verification
  freshness modules (`report/evidence.js`, `report/freshness.js`,
  `report/execcheck.js`) added in 0.4.0 — previously a build that dropped that
  feature would still pass packaging verification.
- Added a `prebuild` script that removes `dist/` before every build. `tsc`
  does not delete output files for source files that no longer exist, so a
  stale `dist/` from a prior branch could ship orphaned modules undetected —
  `verify-pack` allows anything under `dist/**` by design.
- **`techybara init`/`uninstall` now resolve the git repository top-level,
  not `process.cwd()`.** Running `init` from a subdirectory previously wrote
  `.claude/settings.json` and `.techybara/config.json` there instead of at
  the project root Claude Code actually reads — hooks silently never fired,
  and `init` reported success. Both commands now resolve the repo root first
  and print `Installing at the repository root: <path>` when that differs
  from the invoking directory.
- **Six defects caught by newly-added static analysis**, not by the (already
  green) test suite: an untyped hook argument in `src/init.ts` silently read
  as `any` instead of `unknown` (an `Array.isArray` TypeScript-narrowing
  quirk), four dead type assertions in `src/config.ts`/`src/core/git.ts`/
  `src/core/task.ts`/`src/report/receipt.ts` left over from an earlier type
  shape, and a test fixture asserting a `masked` field that doesn't exist on
  `Classification` (the real field is `maskedBy`) — silently a no-op because
  `test/` was excluded from `tsc` entirely until this release.
- **Stop-hook banner: a live sensitive-path change now leads the line**
  instead of trailing after five lower-priority facts, and the
  degraded/"partial" case states that once instead of a leading tag *and* a
  restated "verification limited" at the end of the same line.
- The `Contract` fragment's weaker "observed" (ordering-unproven) state now
  reuses the same `✓ / ✗ / ?` vocabulary `Verification` already uses, instead
  of a fourth glyph (`~`) for the same underlying "not fully trustworthy"
  concept.
- Long pending-check and unresolved-requirement-id lists in the banner are now
  capped with `(+N more)`, matching the cap already applied to sensitive paths.

### Changed
- **`src/cli.ts` (1,018 lines) split into `src/commands/{init,report,receipt,
  contract,check,task,status}.ts`** behind a small `shared.ts` for
  cross-command helpers. `cli.ts` is now ~110 lines of pure command routing.
  No behavior change.
- **The Stop-hook banner's "Next" line surfaces exactly one priority-ordered
  action** instead of every applicable action joined with semicolons — a
  five-item todo list was not actionable.
- **README cut from 612 to ~155 lines.** Reference material moved into
  dedicated docs: `docs/limits.md`, `docs/configuration.md`,
  `docs/named-checks.md`, `docs/completion-contracts.md`, `docs/privacy.md`.
- `CODE_OF_CONDUCT.md`, `CONTRIBUTING.md`, and `SECURITY.md` moved into
  `.github/` (GitHub recognizes community-health files there); `PRODUCT.md`
  renamed to `docs/product-thesis.md`.
- `assets/techybara.png` is no longer shipped in the npm package; the README
  references it via GitHub's raw URL instead.

### Added
- **Named checks can now be required by the completion contract.**
  `requiredChecks` accepts a named-check `id` (from `checks`) alongside the six
  categories. A named-check requirement is satisfied only while
  `techybara next` would report it `fresh` — content equality against current
  bytes, re-derived on every evaluation, with no reset bookkeeping and no
  ordering assumption. This is the ordering-proof contract the category path
  cannot provide. A required id that resolves to neither a category nor a
  configured check is never silently dropped — it stays permanently pending
  and is listed in the new `unresolvedRequirements` field.
- Named-check freshness is now visible in the Stop-hook banner and
  `report.md`'s "Completion contract" section for any check listed in
  `requiredChecks` — previously visible only via a manual `techybara next`.
- `CompletionEvaluation` (and therefore `report --json`'s `completion` field)
  gains `evidenceStrength` (`"exact"` | `"observed"`) and
  `unresolvedRequirements` (string[]). Additive within schema v1 — see
  `docs/report-schema.md`.
- `docs/architecture.md`, `docs/evidence-model.md`, `docs/threat-model.md`,
  `docs/roadmap.md`, `docs/compatibility.md`, `docs/performance.md`,
  `docs/cli-reference.md`, `docs/adapter-contract.md`,
  `docs/testing-strategy.md`, and `docs/decisions/` (with ADR-0001 through
  ADR-0004) — canonical planning documents from a full repository audit.
- `SECURITY.md`, `CODE_OF_CONDUCT.md` (now living in `.github/`).
- `docs/engineering-notes.md` — first-person rationale for the
  observed-lifecycle-events design, the two-evidence-systems mistake, and the
  README claim-audit practice.
- ESLint and Prettier, wired into CI; test files are now type-checked too
  (`tsconfig.test.json`).
- `.github/dependabot.yml` for npm and GitHub Actions updates.

## [0.4.0] - 2026-07-23

### Added
- **Verification freshness for named checks.** Define checks under `checks` in
  `.techybara/config.json` (`id`, `category`, `command`, `cwd`, `inputs`,
  `invalidators`); run one with `techybara run <check-id>`, and see which are
  still trustworthy with `techybara next [--json]`. Freshness is decided by an
  exact, content-derived manifest of each check's scoped files — never by git
  history — and is valid only within the current TechyBara session. Six
  states: `fresh`, `stale`, `failed`, `unknown`, `partial`, `missing`. A
  `fresh` result proves the scoped content is unchanged since the last
  trustworthy pass; it does not prove the code is correct. An empty scope (a
  typo'd glob, or paths that don't exist yet) fails closed to `partial` rather
  than reporting a vacuous `fresh`. Symlinked scope matches are unsupported in
  this release and also fail closed to `partial`. `next` prints each check's
  configured command text so it can be re-run — do not put literal secrets in
  a check `command`; use environment variables instead.

## [0.3.0] - 2026-07-17

### Added
- **Completion contracts.** Projects can declare required verification categories
  with `techybara contract --require test,typecheck,...`. Any new change resets
  the requirements; only trustworthy successes clear them, and later no-edit
  turns can finish the contract. `techybara verify [--json]` exposes a portable
  verdict and exits non-zero when evidence is incomplete or not evaluable.
- **Active-session discovery.** Manual `report`, `report --json`, and `verify`
  commands now use the most recently started session by default, so the follow-up
  command printed by a hook opens the evidence the user was actually shown.

### Changed
- **Clearer end-of-turn evidence.** The Stop message now explains why a
  verification result is unknown, states when verification was not observed,
  shows sensitive paths only when they changed in the latest turn, caps long
  path lists, and gives an actionable `techybara report` follow-up. Sensitive
  path warnings now say explicitly that contents are not retained or displayed
  and are a
  review cue rather than evidence of a breach.

## [0.2.1] - 2026-07-16

### Fixed
- **Receipt attribution no longer trusts the clock.** A verification receipt now
  belongs to the first turn whose Stop hook observes it unclaimed (the checkpoint
  records claimed ids), so a delayed receipt process or a stepped clock can no
  longer misattribute, drop, or double-count a receipt. Receipts are idempotent,
  keyed by the harness's `tool_use_id`, so a re-delivered hook overwrites the same
  file instead of duplicating it.
- **Concurrent lifecycle events are serialized.** A per-session lock guards
  concurrent Stop hooks and duplicate `SessionStart`s; a losing process reports a
  `concurrent` status and consumes no state rather than racing the winner.
- **Executable-bit and submodule changes are seen.** A committed executable-bit
  change collapsed to an identical blob hash and went undetected; file mode is now
  carried through and folded into the diff. Submodules (gitlinks) were compared as
  ordinary blobs — now they are resolved as their own HEAD commit plus a
  content-sensitive dirty signature, catching a committed pointer move, a
  clean→dirty transition, and a further edit inside an already-dirty submodule.
- **State paths are validated and resources are bounded.** State-directory paths
  are checked before use, and receipt/claim handling is capped so an unbounded
  stream of receipts degrades visibly rather than growing without limit.
- **Manual JSON reports no longer read hook stdin.** `techybara report --json` run
  by hand no longer consumes hook input meant for the lifecycle hooks.
- **Redirection no longer destroys a verification result.** `>`, `>>`, `2>&1`,
  `&>` and `<` preserve a command's exit status, but they were treated as
  masking — so the very common `npm run typecheck 2>&1` reported `? typecheck`
  instead of `✓ typecheck`. Verified in a real shell rather than assumed:
  `(exit 1) 2>&1` still reports 1, while `(exit 1) | cat` reports 0. Pipelines,
  `||`, `;`, `&`, `$(…)` and `if` still correctly yield `unknown`.
- **Durable Claude Code hooks.** Hooks are now installed in exec form so they
  survive shell and quoting differences across platforms instead of silently
  failing to fire.

### Changed
- **Legacy and misplaced hooks are migrated.** `techybara init` now detects and
  relocates hooks left by earlier versions or written to the wrong place, so a
  re-init converges on one correct, durable registration instead of stacking
  duplicates.
- **Exact hook health diagnostics.** `techybara status` reports the precise state
  of each expected hook, so a partial or stale installation is named rather than
  reported as a vague "not installed".
- **Change counts name their unit.** `Turn: 1 changed (~1)` became
  `Turn: 1 file modified`, and `Session: 8 changed` became
  `Session: 8 files touched`. `+1`/`~6` required decoding and never said whether
  they counted files, edits, hunks, or lines. Every count is **distinct files**;
  a mix reads `3 files changed (1 added, 2 modified)`.
- Receipts now record **why** an outcome is `unknown` — `piped-exit-status`,
  `masked-exit-status`, `interrupted`, or `unconfirmed-shell` — surfaced in
  `report` and `report --json` (additive within schema v1). The stop line stays
  compact at `? typecheck`.
- A payload that cannot be confirmed as coming from the `Bash` tool now yields
  `unknown` (`unconfirmed-shell`) instead of being judged by POSIX rules that may
  not apply. A reported *failure* is still trusted, since masking only ever
  flatters a result.

### Documentation
- New [docs/shells.md](docs/shells.md): the exact shell semantics assumed, the
  evidence for each rule, nested-shell exit propagation (checked against Claude
  Code 2.1.209 on Windows), and what is deliberately unsupported.
- Durable project-local installation guidance in the README: how to install
  TechyBara into a project so its hooks stay registered across sessions.

## [0.2.0] - 2026-07-15

### Added — Trust Receipts

- **Turn-level tracking.** A durable per-turn checkpoint (`.techybara/sessions/
  <id>/checkpoint.json`) lets TechyBara distinguish what changed in the latest
  turn from what changed across the whole session, which files changed earlier
  and have been left alone since, and which were changed and then restored. The
  checkpoint advances only after a turn is fully processed; a manual
  `techybara report` never consumes a turn.
- **Verification receipts.** New `PostToolUse` and `PostToolUseFailure` hooks
  (scoped to `Bash`) record which verification commands ran — test, typecheck,
  lint, build, format, package — and whether the harness reported them as
  succeeding. The outcome is taken from *which lifecycle event fired*, never
  from parsing output, so a `success` receipt is evidence from the harness
  rather than a claim by Claude.
- **Exit-status honesty.** A command whose shell form can hide a failure
  (`npm test || true`, a pipe, a trailing `;`, backgrounding, `$(…)`, `if`) is
  recorded as `unknown`, never `success`. `&&` is exempt because it
  short-circuits and still propagates a failure. This is not theoretical: during
  verification a real session ran a *failing* test suite in a form whose tool
  call still succeeded, and the guard is what kept it from being reported as a
  pass.
- **Interrupted commands are `unknown`, not `fail`.** Claude Code reports an
  interrupt through `PostToolUseFailure` with `is_interrupt: true`. A command
  that never reached a verdict is not a failed test.
- **Duration**, taken from Claude Code's own `duration_ms` for the run that
  decided the outcome. Omitted when the harness supplies none — never estimated.
- **Deterministic risk categories.** Changed files are grouped by a hardcoded,
  ordered, first-match-wins table: dependency manifests and lockfiles, CI/CD
  workflows, migrations and schema, auth paths, tests, project configuration,
  and ordinary source. No model, no network, no heuristics. Nothing is ever
  labelled "safe".
- **`techybara report --json`.** A versioned, machine-readable report for agent
  adapters and CI, with a top-level `schemaVersion`. JSON is the only thing on
  stdout; diagnostics go to stderr, and a failed run still emits a valid
  document rather than silence. Documented in [docs/report-schema.md](docs/report-schema.md).
- **`npm run dogfood`.** An end-to-end harness that packs the real tarball,
  installs it into an isolated git repo, drives the full hook lifecycle, and
  asserts turn/session totals, protected-path visibility, receipt honesty,
  privacy, and uninstall isolation. Wired into `ci-gate` on Linux and Windows.
- `npm run verify-pack` as an alias for the existing packaging check.
- `.claude/settings.json` is now committed, so maintainers dogfood TechyBara on
  TechyBara. See [CONTRIBUTING.md](.github/CONTRIBUTING.md#dogfooding).

### Changed

- The one-line banner now leads with the turn and carries the session as
  context, plus any observed verification:
  `🦫 Turn: 3 changed (+1, ~2) · Session: 7 changed · ✓ test · ⚠️ protected: .env`
- The Markdown report groups session changes by risk category instead of by
  change kind; each file still states its kind inline. It also gains a
  latest-turn section, a "changed earlier this session" section, and a
  "Verification observed" section that says
  `Verification not observed for this turn.` when nothing ran.
- Repeat-suppression now accounts for verification: a turn whose verification
  failed or could not be trusted is never silently suppressed, even when the
  file delta is byte-identical to the previous report. Previously a turn that
  changed nothing new but flipped tests from passing to failing would have gone
  unreported.
- `techybara status` reports a v0.1-era install (Stop hook but no receipt hooks)
  as *not installed*, so it prompts the re-init that enables verification.
- Hook registration and removal are now driven by a single table, so a newly
  registered hook cannot be orphaned by `uninstall`. Recognition stays narrowly
  anchored to TechyBara's own subcommands — an unrelated user hook that happens
  to run some other `cli.js` is never touched.

### Fixed

- **An unusable git no longer makes TechyBara silent.** "Not a git repository"
  and "git could not be run at all" both surfaced as `not-a-repo`, which is
  silent by design — so if git ever broke mid-session (uninstalled, off PATH),
  every subsequent turn stayed quiet while the user read that silence as
  "nothing changed". These are now distinct: `not-a-repo` still no-ops quietly,
  while the new `git-unavailable` status is always surfaced.
- `report --json` no longer exits silently on its internal timeout. It emitted
  empty stdout with a success code — indistinguishable from "nothing to report"
  — and now emits a valid `status: "error"` document and exits non-zero.
- `installWatchdog` now returns a disposer and each command clears it when its
  work completes. Previously the process-exiting timer stayed armed past the
  work it protected, which could take down a host that outlives the command.

### Security / Privacy

- Receipts store only a category, an outcome, a timestamp, and (when the harness
  supplies one) Claude Code's own `duration_ms`. Command text is
  **never** persisted (it can carry credentials, e.g. an `Authorization` header
  in a `curl`), stdout and stderr are never read, and environment values are
  never touched. Commands that are not verification activity produce no receipt
  at all.
- The dogfood harness asserts this: it sweeps the whole `.techybara/` directory
  for secret values, command text, and file contents on every CI run.

## [0.1.1] - 2026-07-14

### Fixed
- The protected-path filesystem walk no longer traverses build/cache output on
  every turn (measured ~426 ms/turn on a 30k-file repo), and large trees no
  longer produce false partial-verification warnings from walk truncation.
- A manual `techybara report` no longer consumes the repeat-suppression
  fingerprint — debugging by hand can't silence the next automatic hook banner.

### Changed
- The protected walk now skips `.next`, `dist`, `build`, `out`, `coverage`,
  `__pycache__`, `venv`, `.venv`, `target`, and `.cache` (in addition to `.git`,
  `node_modules`, `.techybara`). Gitignored secrets inside these directories are
  no longer scanned; git-visible ones are still detected.

### Documentation
- `HANDOFF.md` marked as a historical snapshot and its stale `ignorePaths` note
  corrected.

## [0.1.0] - 2026-07-14

First public, experimental release.

### Added
- Session-level change reporting after each Claude Code turn — what changed
  *during the session*, not just what was already dirty before it began.
- Detection of tracked, staged, untracked, and committed-during-session changes.
- Protected-path detection (e.g. `.env`, keys, credentials, `auth/`, CI
  workflows), including files that are gitignored.
- Automatic `SessionStart` and `Stop` hook installation via `techybara init`
  (additive — existing hooks are preserved).
- Partial-verification warnings: TechyBara stays silent only after a complete
  comparison, and surfaces a visible warning when verification is incomplete,
  degraded, times out, or a baseline is missing.
- Configuration (`protectedPaths`, `ignorePaths`, `maxFiles`, `maxFileSizeMB`)
  and diagnostic commands (`status`, `report`, `snapshot`, `uninstall`).

### Security / Privacy
- No network calls at runtime — no telemetry, analytics, or update checks.
- File contents are never retained or displayed; reports contain paths, change
  kinds, and internal git blob hashes only.
- Zero third-party runtime dependencies.

### Known limitations
This is an early v0.1 release with deliberate boundaries (end-state comparison,
no change attribution, symlinks skipped in the protected scan, and more). See
[What TechyBara cannot see](./README.md#what-techybara-cannot-see) rather than
duplicating them here.

[Unreleased]: https://github.com/mercydeez/techybara/compare/v0.5.0...HEAD
[0.5.0]: https://github.com/mercydeez/techybara/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/mercydeez/techybara/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/mercydeez/techybara/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/mercydeez/techybara/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/mercydeez/techybara/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/mercydeez/techybara/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/mercydeez/techybara/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/mercydeez/techybara/releases/tag/v0.1.0
