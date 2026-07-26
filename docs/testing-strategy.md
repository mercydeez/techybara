# Testing strategy

## What exists today

**Layer 1 — unit/integration via Vitest (`npm test`).** 29 files under `test/`, all
importing from `../src/*.js` directly (never `dist/`). Every test that needs a repository
creates a real throwaway git repo with `mkdtempSync` + `execFileSync("git", ...)` and
tears it down in `afterEach` — there are no fixture directories and no mocked filesystem.
`git-fidelity.test.ts` specifically exists to verify parsing code against git's actual
output shapes rather than assumptions. `receipt.test.ts` includes a
`describe("real captured hook payloads (Claude Code 2.1.209)")` block using payload shapes
captured from an actual session, not invented ones.

**Layer 2 — packed-tarball verification (`npm run verify-pack`).** Physically inspects
the `.tgz` (gunzip + hand-written ustar reader, zero dependencies) rather than trusting
`package.json` metadata. Checks required files present, forbidden files absent, no source
maps, no non-JS under `dist/`. See `roadmap.md` P1-4 for its current gap (stale
`REQUIRED_DIST` list).

**Layer 3 — real installation dogfood (`npm run dogfood`).** Builds, packs, installs the
tarball with `npm install --no-save` into an isolated temp repo, then drives every CLI
invocation through the *installed* `node_modules/techybara/dist/cli.js` — never imports
`src/`. Exercises: idempotent init, hook registration exactness, a multi-turn session with
real content changes, a gitignored `.env` catch, masked/piped/interrupted exit statuses,
genuinely parallel receipt writes (8 concurrent processes), malformed hook payloads,
completion contracts, the JSON report contract, a full privacy sweep of `.techybara/`
(recursively, asserting no secret value/command text/file contents anywhere), and
uninstall preserving unrelated hooks. Runs on ubuntu-latest and windows-latest in CI. See
`roadmap.md` P1-5 for its current gap (never touches `run`/`next`).

**Layer 4 — cross-platform CI.** 3 OS × 4 Node matrix for the unit suite; 2 OS for
dogfood; 1 OS for package-verify. See `compatibility.md`.

## What does not exist

- **State-machine property tests.** `evaluateFreshness()` and `evaluateContract()` are
  pure functions tested by example (`freshness.test.ts`, `contract.test.ts`), not by
  property/fuzz generation over the state space. The invariants listed in the audit brief
  ("partial can never become complete without new complete evidence", "an empty scope
  cannot be fresh", etc.) are true today by inspection of the example tests, not proven
  exhaustively.
- **Mutation testing** for evidence-critical code (`freshness.ts`, `contract.ts`,
  `evidence.ts`).
- **Fuzz testing** for the glob compiler (`core/glob.ts`), the shell-masking classifier
  (`shellCode`/`maskReason` in `receipt.ts`), or path normalization (`config.ts`'s
  `normalizeScopeGlob`/`normalizeRepoRelativeDir`).
- **Crash-consistency tests** that kill the process mid-write and assert recovery — the
  atomic-write design (`fsutil.ts`) makes this safe by construction, but no test actually
  simulates a kill between the temp-file write and the rename.
- **A real Claude Code harness test.** Everything is simulated hook payloads (verified
  once empirically per the header comment in `hooks/adapter.ts`, not re-verified in CI
  against a live `claude -p` session).
- **Performance benchmarks.** See `performance.md`.
- **Security regression tests** as a distinct suite — privacy guarantees are tested
  (the dogfood privacy sweep), but there's no dedicated adversarial-input suite beyond
  the malformed-hook-payload cases already in dogfood step 11.

## Invariants this suite currently defends (verified by reading test assertions, not by new tooling)

- A failed check can never be fresh (`freshness.test.ts`, rule 4 in `evaluateFreshness`).
- An empty scope cannot be fresh (`evidence.test.ts` — the "vacuously exact" hazard).
- A receipt from another session cannot satisfy freshness (`freshness.test.ts`, rule 3).
- A masked or piped exit status is never read as success (`receipt.test.ts`,
  `dogfood.mjs` steps 7/7b/7c).
- Hook failure/timeout never produces silence implying completeness (watchdog tests,
  `json-report.test.ts`'s timeout coverage).
- Sensitive contents/command output never enter persisted state (dogfood's recursive
  privacy sweep, on every CI run, Linux and Windows).

## What this pass does NOT change

Adding `test/config-invalid.test.ts` (P0-2) and the P0-1 contract regression test follows
this same layered approach — Vitest unit coverage first, then a dogfood addition for
named checks (P1-5) so the packaging layer catches the same class of bug the unit layer
catches. No new testing infrastructure (no new runner, no new mocking framework) is
introduced.
