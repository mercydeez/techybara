# Roadmap

Derived from the Phase 0 truth audit (2026-07-26) of `main`@`9584ad8`. Ranked P0-P3;
complexity is S/M/L/XL, not a time estimate. "Release-blocking" means it must land
before the next version bump communicates a trust claim the code doesn't back up.

Phases (see also `product-thesis.md`'s roadmap guardrails, which this must not contradict):

- **Phase 0 — truth audit** (this document, `docs/architecture.md`, `docs/evidence-model.md`, `docs/threat-model.md`) — done.
- **Phase 1 — evidence-engine hardening** — P0-1, P0-2, P1-6 below.
- **Phase 2 — Claude Code integration excellence** — P1-3, P1-4, P1-5 below.
- **Phase 3 — CLI and terminal UX** — observe/enforce split done in 0.5.0 (the `enforce` flag); `doctor` not started.
- **Phase 4 — documentation and open-source quality** — SECURITY.md/CODE_OF_CONDUCT.md/GOVERNANCE.md (this pass), committable team config (P2).
- **Phase 5 — performance and reliability** — no benchmarks exist yet; see `performance.md`.
- **Phase 6 — portable adapter architecture** — not started; single adapter today.
- **Phase 7 — PR and CI receipts** — `report --pr` done in 0.5.0; CI side not started.
- **Phase 8 — ecosystem and team policy** — not started.

No later phase starts while a P0 in an earlier phase is open. **P0-1 and P0-2 are
closed** (`9fb063f`, unreleased — see `CHANGELOG.md`'s `[Unreleased]` section); their
entries below are kept with a `Status:` line rather than deleted, so the reasoning stays
readable next to the fix. Phase 1's remaining open item is P1-7.

---

## P0 — possible incorrect evidence, data exposure, silent failure, or broken package

### P0-1: Within-turn ordering — a check that passed before an edit satisfies the contract

- **Status: FIXED** in `9fb063f` (unreleased). Named-check freshness is now a first-class
  contract requirement; category-only requirements are labeled `evidenceStrength: "observed"`
  instead of rendering an unqualified `✓ complete`. Regression coverage:
  `test/contract-named-checks.test.ts`.
- **Problem:** `evaluateContract()` (`report/contract.ts:81-102`) resets `pending` when
  the turn has any file change, then clears a category from `pending` if `summarize()`
  finds a `success` receipt anywhere in `turnReceipts` — with no check that the receipt's
  underlying command ran *after* the edit. `unclaimedReceipts()` (`report/receipt.ts:501`)
  buckets receipts to a turn by claim-set membership, never by timestamp comparison, and
  no hook fires on `Edit`/`Write` (`init.ts:41-48` registers only `SessionStart`, `Stop`,
  `PostToolUse:Bash`, `PostToolUseFailure:Bash`), so there is no lifecycle event that could
  even carry an ordering signal for the category path.
- **User impact:** `techybara verify` and the Stop banner can report `✓ complete` for a
  turn where the agent edited a file *after* its last passing test run, with zero evidence
  the edit didn't break anything. This is the exact failure mode the product exists to
  prevent.
- **Correctness/adoption risk:** Direct contradiction of README claims #33 ("configured
  checks stay pending after a change until TechyBara observes trustworthy successes for
  all of them"), #58, #59. A user who trusts a green contract here is trusting nothing.
- **Proposed solution:** Named-check requirements (v2 scoped evidence) become a first-class
  contract requirement, satisfied iff `evaluateFreshness()` returns `fresh` — which is
  ordering-proof by construction (content equality against current bytes, not a receipt
  timestamp). Category requirements are kept for backward compatibility but the contract
  gains an explicit `evidenceStrength: "exact" | "observed"`, and the renderer stops
  showing an unqualified `✓ complete` when any requirement is category-only. See ADR-0002.
- **Alternatives considered:**
  - *Fail closed for categories* — a same-turn success can never satisfy its requirement;
    rejected as a breaking change to `verify`'s exit code for a normal edit-then-test flow
    (flips 0→1 for existing users) without adding any new capability.
  - *Relabel only* — add a caveat to output without changing contract logic; rejected as
    insufficient because `verify`'s exit code (the actual CI gate) would remain wrong.
- **Files affected:** `src/config.ts` (requiredChecks accepts named-check ids),
  `src/report/contract.ts`, `src/report/run.ts`, `src/report/render.ts`, `src/report/json.ts`.
- **Migration implications:** Additive. Existing category-only `requiredChecks` configs
  keep working, keep their current (weaker) semantics, and are now visibly labeled as such.
- **Tests required:** Regression test reproducing the exact repro (`receipt(test, pass)` →
  edit → one Stop must not read `✓ complete`); named-check contract goes stale on a scoped
  edit and fresh again after re-run; a check whose out-of-scope neighbor changed stays fresh.
- **Documentation required:** README completion-contracts section, `evidence-model.md`
  (already states this), `docs/report-schema.md` if `CompletionEvaluation`'s JSON shape
  changes.
- **Benchmark implications:** None — no new filesystem walk, reuses existing `captureScope`.
- **Acceptance criteria:** The repro above cannot produce `✓ complete`/`evidenceStrength:
  "exact"` without an actual ordering-proof (fresh named check).
- **Dependencies:** None.
- **Complexity:** M.
- **Release-blocking:** Yes.

### P0-2: A broken `.techybara/config.json` silently disables all policy

- **Status: FIXED** in `9fb063f` (unreleased). `readConfigDocument()` now returns a
  three-way `absent | invalid | ok` result; an invalid config produces a visible partial
  report, `techybara status` reports `config: unreadable`, and `techybara next` exits `1`.
  Regression coverage: `test/config-invalid.test.ts`.
- **Problem:** `loadConfig()` (`config.ts:71-74`) returns hardcoded defaults on any
  `JSON.parse` failure. `loadCheckDefinitions()` (`config.ts:325-328`) independently
  returns `{checks: [], issues: []}` on the same failure. Both are indistinguishable from
  "no config file exists" — there is no `invalid` state distinct from `absent`.
- **User impact:** A trailing comma (or any malformed edit) in `.techybara/config.json`
  silently: (a) reverts custom `protectedPaths` to defaults — a user's `**/*.p12` rule
  stops catching secrets with zero warning; (b) empties `requiredChecks`, so the contract
  reports `not-configured` instead of erroring; (c) makes `techybara next` print "No named
  checks configured" and **exit 0**.
- **Correctness/adoption risk:** Directly contradicts README claim #122 ("`next`... never
  implies the repository is verified") — exit 0 with no checks configured due to a config
  parse error is exactly that false implication. A team that commits `checks.json`-style
  policy has zero signal when it breaks.
- **Proposed solution:** A shared `readConfigDocument()` that returns a three-way result
  (`absent` / `invalid` / `ok`) instead of two independent silent-fallback readers.
  `run.ts` calls `markPartial()` on `invalid`, naming the file and the parse reason —
  reusing the existing degraded-report mechanism rather than inventing a new one.
  `cmdStatus`/`cmdNext` surface the same distinction; `next` exits 1, not 0, on invalid
  config.
- **Alternatives considered:** *Throw and crash the hook* — rejected; a hook that can
  crash the Stop event risks disrupting the agent session, which the whole codebase
  treats as a hard constraint (`always exit 0` is repeated as a comment in
  `hooks/adapter.ts`). Fail-visible-but-non-fatal is the established pattern
  (`markPartial`) and this reuses it rather than adding a second one.
- **Files affected:** `src/config.ts`, `src/report/run.ts`, `src/cli.ts`.
- **Migration implications:** None — behavior for a *valid* config is byte-identical.
- **Tests required:** `test/config-invalid.test.ts` — malformed JSON, non-object JSON,
  oversized file each produce a visible partial and non-zero `next`; a valid config with
  unknown extra keys stays silent (no new noise introduced).
- **Documentation required:** README's config section gains one sentence on this behavior.
- **Benchmark implications:** None — same number of file reads (currently two redundant
  reads of the same file; this fix removes the duplication).
- **Acceptance criteria:** Hand-corrupting `.techybara/config.json` in a throwaway repo
  produces a visible ⚠️ naming the file, `techybara next` exits 1, `techybara status`
  says `unreadable`.
- **Dependencies:** None.
- **Complexity:** S.
- **Release-blocking:** Yes.

---

## P1 — required for trusted daily use

### P1-3: `init`/`uninstall` resolve `process.cwd()`; everything else resolves git top-level

- **Problem:** `cli.ts:917` (`cmdUninstall`) and `cli.ts:936` (`cmdInit`) pass
  `process.cwd()` directly. Every other command resolves `getToplevel(cwd)` first.
- **User impact:** `npx techybara init` run from a subdirectory writes
  `.claude/settings.json` and `.techybara/config.json` there instead of at the project
  root Claude Code actually reads. The hooks silently never fire; `init` reports success.
- **Correctness/adoption risk:** Silent no-op install is close to the worst first-run
  experience a CLI tool can have. `techybara status` *does* diagnose correctly against
  the top-level (`cli.ts:887`), but only if the user thinks to run it after a "successful"
  init.
- **Proposed solution:** `cmdInit`/`cmdUninstall` resolve `getToplevel()` first, matching
  every other command; when outside a git repo or run from a subdirectory, print which
  root was used (or a clear "not a git repository" error) rather than silently operating
  on cwd.
- **Alternatives considered:** *Warn but proceed at cwd* — rejected; there's no valid
  reason to install hooks somewhere Claude Code won't read them, so failing clearly is
  strictly better than a warning a user can miss in scrollback.
- **Files affected:** `src/cli.ts`, `src/init.ts` (its `cwd` param is already correct —
  only the call sites are wrong).
- **Migration implications:** None for users who already run `init` from the repo root
  (the documented flow). Users currently relying on the subdirectory bug (unlikely, since
  it doesn't work) see a behavior change from silent-noop to explicit resolution.
- **Tests required:** `init`/`uninstall` invoked with `cwd` set to a subdirectory of a
  git repo must resolve and act at the repo root.
- **Documentation required:** None beyond the existing install instructions, which
  already say "from the repo root."
- **Benchmark implications:** None (`getToplevel` is a single `git rev-parse` call).
- **Acceptance criteria:** `init` run from `<repo>/src/` installs hooks readable by
  Claude Code at `<repo>/.claude/settings.json`.
- **Dependencies:** None.
- **Complexity:** S.
- **Release-blocking:** No, but should land with the Phase 1 P0 fixes.

### P1-4: `verify-pack`'s `REQUIRED_DIST` predates v0.3.0/v0.4.0

- **Problem:** `scripts/verify-pack.mjs:27-39` hardcodes a list of dist entry points that
  must exist in the packed tarball. It has not been updated since named-check freshness
  (`report/evidence.js`, `report/freshness.js`, `report/execcheck.js`) or completion
  contracts shipped.
- **User impact:** A build that dropped the entire verification-freshness feature — say,
  a bad merge or a broken `tsc` incremental cache — would still pass `npm run
  verify-pack` and ship to npm.
- **Correctness/adoption risk:** This is exactly the "tests that can pass while the
  package is broken" class the audit brief calls out, and it's in the one script whose
  entire job is to prevent that class of failure.
- **Proposed solution:** Add the missing entries; add a comment tying each addition to
  the feature it protects (matching the existing style for the Trust Receipts entries),
  so the next feature's author has a template to follow instead of forgetting again.
  **Discovered while fixing this**: `tsc` does not delete output files for source files
  that no longer exist, so a `dist/` left over from a prior branch/feature (verified: a
  branch switch away from `scope-guard-pr1` left `dist/core/task.js` and
  `dist/core/workspace.js` on disk with no `.ts` source backing them) is silently
  allowed by `verify-pack`'s `isAllowed()` check, which permits anything under
  `dist/**`. Fixed alongside this finding with a `prebuild` script
  (`rmSync('dist', {recursive:true,force:true})`) that runs automatically before every
  `npm run build`.
- **Alternatives considered:** *Derive REQUIRED_DIST from `src/` automatically* — more
  robust long-term but changes the script's nature (it currently deliberately does not
  check exact file count, to tolerate legitimate drift); deferred to P2 as a possible
  follow-up, not blocking this fix.
- **Files affected:** `scripts/verify-pack.mjs`.
- **Migration implications:** None.
- **Tests required:** None new (this *is* the test); confirm current `npm run
  verify-pack` still passes with the additions.
- **Documentation required:** None.
- **Benchmark implications:** None.
- **Acceptance criteria:** Reverting `report/evidence.ts`'s build output would fail
  `verify-pack`.
- **Dependencies:** None.
- **Complexity:** S.
- **Release-blocking:** No, but cheap enough to land with Phase 2.

### P1-5: The packaged dogfood harness never exercises the v0.4.0 flagship feature

- **Problem:** `scripts/dogfood.mjs`'s 11 steps cover
  `init/uninstall/status/snapshot/receipt/report/contract/verify`. `techybara run` and
  `techybara next` — the entire named-check freshness feature — are exercised only by
  `src`-importing vitest files, never through the installed tarball.
- **User impact:** A packaging bug specific to named checks (a missing dist file, a path
  resolution difference between `src` and compiled `dist`, an ESM/CJS interop issue)
  would not be caught by CI's `dogfood` job, only by a real user hitting it after install.
- **Correctness/adoption risk:** This is the audit brief's "never accept source-only
  tests as sufficient" principle, violated for exactly the feature this product leads
  with.
- **Proposed solution:** Add a dogfood segment: define a check in the installed repo's
  config, `run` it, confirm `next` reports `fresh`, edit a scoped file, confirm `next`
  reports `stale` with the right `invalidatedBy` path, edit an unscoped file, confirm it
  stays `fresh` for the right reason. All through the installed tarball's CLI, matching
  every other step in the script.
- **Alternatives considered:** None — this is table-stakes coverage, not a design choice.
- **Files affected:** `scripts/dogfood.mjs`.
- **Migration implications:** None.
- **Tests required:** This is itself a test addition.
- **Documentation required:** None.
- **Benchmark implications:** Adds a small amount of CI time (a few extra CLI
  invocations); not measured, expected negligible relative to the existing 11 steps.
- **Acceptance criteria:** `npm run dogfood` fails if `techybara run`/`next` are broken
  in the packaged build.
- **Dependencies:** None.
- **Complexity:** M.
- **Release-blocking:** No, but should land with P0-1 since it's the coverage gap that
  let the ordering bug ship unnoticed by packaging-level tests.

### P1-6: Named-check freshness is invisible where the user actually looks

- **Problem:** `evaluateNamedChecks()` is called from exactly one place —
  `cmdNext` (`cli.ts:646`). The Stop banner, `report.md`, and `report --json` never
  mention a stale named check.
- **User impact:** The product's actual differentiator — *"backend:test is stale because
  src/auth/session.ts changed"* — can only be seen by manually running `techybara next`.
  It never appears in the place the agent and the user read every turn.
- **Correctness/adoption risk:** This is a usage/adoption risk more than a correctness
  one (the data is accurate where it does appear), but it means the strong evidence
  primitive is effectively invisible in normal use.
- **Proposed solution:** Land together with P0-1 — once named checks are contract
  requirements, `runReport()` naturally needs their freshness results to evaluate the
  contract, so wiring them into the report/banner is the same change, not a second one.
- **Files affected:** Same as P0-1.
- **Complexity:** Folded into P0-1's M.
- **Release-blocking:** Bundled with P0-1.

### P1-7: `techybara task start|status` ship undocumented, consumed by nothing

- **Status: FIXED** in 0.5.0 by deletion: `core/task.ts`, `core/workspace.ts` and `commands/task.ts` are gone. Rebuild from PR #19 if `scope` is ever wanted.

- **Problem:** Commit `85792b4` (merged upstream as PR #19, originally developed on
  branch `scope-guard-pr1`) added `core/task.ts`, `core/workspace.ts`, and
  `task start`/`task status` to `COMMANDS`/`USAGE`. The consuming command
  (`techybara scope`, stated in the original commit message as "PR2") does not exist.
  The commands are absent from README, absent from `CHANGELOG.md [Unreleased]`, and
  (until this pass added it) absent from `scripts/verify-pack.mjs`'s required-dist list;
  still absent from `scripts/dogfood.mjs`.
- **User impact:** A user who runs `techybara task start` gets a working command with no
  documented purpose and no visible payoff — it writes state nothing else reads yet.
- **History:** Originally frozen unmerged on this branch (see ADR-0003) while it was cut
  from `main` before this commit, specifically so the P0-1/P0-2 evidence fixes weren't
  gated on an unrelated, unfinished feature. `origin/main` merged it independently as
  PR #19; this branch has since been rebased onto that `origin/main`, so Scope Guard is
  now part of this branch's history too. ADR-0003 is marked superseded, not the finding
  itself — the undocumented/untested-in-dogfood state below is still real and still open.
- **Proposed solution (future):** Either finish `techybara scope` (PR2) so the shipped
  state has a consumer, document it, and add dogfood coverage — or don't merge task
  state ahead of its consumer next time.
- **Files affected:** N/A until unfrozen.
- **Complexity:** L (finishing PR2) or S (documenting what exists, if merged as-is).
- **Release-blocking:** No — not on `main`.

---

## P2 — required for adoption, portability, or contributor quality

- **Committable team policy.** `init.ts:420` appends `.techybara/` to `.gitignore`
  wholesale, so `config.json`/`checks` can never be committed as shared team policy. The
  target split (`config.json` + `checks.json` committable, `config.local.json` /
  `sessions/` / `cache/` ignored) needs a migration design — existing users' `config.json`
  currently lives inside the ignored tree — before any code moves. Complexity **M**,
  needs a dedicated ADR before implementation, not a drive-by fix.
- ~~**Missing community-health files.**~~ Done: `SECURITY.md` and `CODE_OF_CONDUCT.md`
  live in `.github/` (GitHub recognizes both there). `GOVERNANCE.md` was added and later
  removed — a single-maintainer project's governance is "there is one maintainer,"
  which `.github/CONTRIBUTING.md` already states; a separate file was process without
  substance.
- **No `techybara doctor`.** `status` checks git/repo/hooks/contract configuration but
  never performs an end-to-end write+read+hook round-trip, so a broken hook and a quiet
  healthy turn currently look identical from the outside. Complexity **M**.
- **Pruned-directory list duplicated in three files.** `config.ts:176`, `evidence.ts:49`,
  `protected.ts:21` all hardcode the same directory-name set with
  "KEEP IN SYNC" comments, accepted deliberately to avoid an import cycle. A drift here
  silently changes verification scope. Complexity **S** to extract into a leaf module
  with no cyclic imports (e.g. `core/constants.ts`) — worth doing opportunistically, not
  urgent enough to be P1.
- **Doc drift.** `CHANGELOG.md`'s `0.2.0` entry claims `.claude/settings.json` is
  committed; `.gitignore` and `CONTRIBUTING.md` now say otherwise. `docs/report-schema.md`'s
  worked example still shows `"tool": {"version": "0.2.0"}`. `tsconfig.json` excludes
  `test/**`, so `npm run typecheck` never type-checks the test suite itself. Complexity
  **S** each; low priority, batched into a future docs pass.

## P3 — optional enhancement

- Derive `verify-pack`'s `REQUIRED_DIST` from `src/`'s module tree automatically instead
  of a hand-maintained list (see P1-4's alternatives).
- Bounded redaction of command text echoed by `techybara next` (disclosed limitation in
  the RFC; not urgent because it's user-authored config, the same trust class as
  `protectedPaths`).
- Rename detection in the diff engine (currently delete+add) — deferred since HANDOFF.md,
  no evidence-correctness impact.

---

## Claim audit summary

141 concrete claims extracted from README.md. Full per-claim results in
`docs/decisions/README.md`'s appendix reference — kept out of this file to keep the
roadmap scannable.

- **Contradicted (2):** contract-ordering claims (#33/#58/#59, P0-1); `next` never
  implying verified (#122, P0-2).
- **Incomplete (1):** the Commands table omits `task start`/`task status` (P1-7).
- **Verified mechanically or by existing tests:** the entire privacy/safety core — no
  network surface, zero runtime dependencies, command text/output/contents never stored,
  hook durability, protected-scan-limit surfaces as partial, gitignored `.env` caught
  without leaking, masked/piped exit statuses never read as success.
- **Unverified, not contradicted (1 flagged):** protected file >64 MB falling back to
  size+mtime comparison with the report marked partial — no test found; a regression test
  is a good small follow-up (not currently P0/P1 since no evidence it's actually broken,
  just untested).
