# Performance

## Status: no benchmarks exist

There is no benchmark suite, no CI performance job, and no measured p50/p95/p99 numbers
anywhere in this repository as of this audit. Every number in this document is a
configured *cap*, not a measured result. Do not quote any figure here as a performance
claim — the brief's target budgets (p50 < 75ms, p95 < 200ms, p99 < 500ms) are aspirational
and unvalidated; they are recorded here as the target to benchmark against, not as
something achieved.

## Where the cost is, structurally

Per Stop-hook turn (`report/run.ts`):
1. One `captureSnapshot()` — a `git status --porcelain=v2` call plus content hashing of
   every dirty/untracked file up to `maxFiles` (default 2000), plus a direct filesystem
   walk for `protectedPaths` (capped at 50,000 entries).
2. Two pure-in-memory diffs against that single capture (turn delta, session delta) —
   "capture once, diff twice" is a deliberate cost-halving decision, per `run.ts`'s own
   comment.
3. If HEAD moved during the session: a `git diff --name-status` plus chunked
   `git ls-tree`/`git hash-object` calls (200 paths per invocation).
4. Contract evaluation, Markdown rendering, one atomic write.

Per named-check evaluation (`report/evidence.ts`, only when `techybara run`/`next` are
invoked — not on the Stop-hook path today, see `roadmap.md` P1-6):
- One filesystem walk per check over `inputs ∪ invalidators`, capped at 50,000 entries
  walked / 2,000 manifest entries kept, SHA-256 over each matched file up to 5 MiB.
- `techybara run` additionally spawns the check's own command as a child process.

## Configured safety caps (not measured, but load-bearing for correctness)

| Cap | Value | File |
|---|---|---|
| Snapshot `maxFiles` (degrade to status-only) | 2000 (configurable) | `config.ts` |
| Snapshot `maxFileSizeMB` | 5 MB (configurable) | `config.ts` |
| Protected-file hash ceiling | 64 MB | `snapshot.ts` |
| Protected-path walk cap | 50,000 entries | `protected.ts` |
| Verification-scope walk cap | 50,000 entries | `evidence.ts` |
| Verification-scope manifest cap | 2,000 entries | `evidence.ts` |
| Verification-scope per-file hash cap | 5 MiB | `evidence.ts` |
| Evidence record size cap | 1 MiB (binary-search-trimmed) | `evidence.ts` |
| State file size cap | 8 MiB | `fsutil.ts` |
| Hook stdin cap | 256 KiB | `hooks/adapter.ts` |
| Report Markdown cap | 1 MiB | `run.ts` |
| Receipt store cap | 10,000 files, 4 KiB each | `receipt.ts` |
| Claimed-receipts cap | 10,000 | `types.ts` |
| Hook watchdog | 5s (snapshot/report), 2s (receipt) | `cli.ts` |

Every cap above degrades to a visible `partial`/degraded state on overflow rather than
silently truncating (see `evidence-model.md`). None of them have been validated against
a real large repository — only against synthetic caps forced low in unit tests (e.g.
`maxManifestEntries` overrides in `evidence.test.ts`).

## What's needed before this document can carry real numbers

A reproducible benchmark harness (per the brief's target matrix: 1k/10k/100k files, clean
vs dirty, cold vs warm cache, at minimum Linux + Windows since those are the two OSes CI
already dogfoods on) does not exist yet. This is tracked as roadmap Phase 5 and is not
started. Until it exists, any performance claim in README or elsewhere must stay
qualitative ("bounded by configurable caps"), not numeric.
