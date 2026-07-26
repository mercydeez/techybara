# Evidence model

TechyBara records two independent kinds of evidence today. This document defines the
strength vocabulary used across both, states exactly what each kind proves, and is
explicit about the one place evidence strength is currently *not* enforced correctly
(tracked as P0-1 in [`roadmap.md`](./roadmap.md), fixed by ADR-0002).

## Evidence-strength vocabulary

| Strength | Meaning | Used by |
|---|---|---|
| `exact` | Derived from a byte-for-byte content comparison of a fully-captured scope. Nothing was truncated, nothing was excluded, nothing was estimated. | v2 scoped evidence (`report/evidence.ts`), the session/turn file delta when `degraded: false` |
| `trusted` | Derived from an unambiguous lifecycle signal whose shape cannot be spoofed by command composition (e.g. "the event that fired IS the verdict"), but not bound to specific file content. | v1 receipt outcome for a single command, before category-level aggregation |
| `observed` | A category-level or command-level signal was recorded, but nothing ties it to a specific state of the files it presumably covers. | v1 receipt categories as consumed by the **category** completion contract |
| `partial` | Evidence exists but a known limit was hit (walk cap, oversized file, symlink match, corrupt/truncated record, config unreadable) — never silently treated as complete. | Degraded snapshots, truncated evidence manifests, unreadable config (post P0-2 fix) |
| `unknown` | The result cannot be classified as pass or fail — a masked/piped exit status, a `changed-during-run` scope, an interrupted command. Never treated as success. | Receipt outcomes, freshness `unknown` state |
| `unavailable` | The capability does not exist for this path — e.g. attribution between agent/human/IDE, which TechyBara never claims for any file. | Attribution fields that don't exist in the schema at all |

No renderer is permitted to collapse `partial`, `unknown`, or `unavailable` into a
green/success display. `renderOneLine()` enforces this by re-prefixing the entire line
with `⚠️ Partial report` whenever `degraded` is true on either delta, rather than adding
a footnote to an otherwise-positive line.

## What v1 receipts prove

A receipt is written when a `Bash` tool call fires `PostToolUse` or `PostToolUseFailure`,
and `classifyCommand()` (`report/receipt.ts`) recognizes the command shape as one of six
categories (`test`, `typecheck`, `lint`, `build`, `format`, `package`).

**Proves:** *a command whose shape matches this category ran, and the harness's own
lifecycle event says whether it succeeded* — never parsed from output, never taken on
Claude's word.

**Does not prove:**
- that the command covered the specific files changed in this turn (no scope at all);
- that the command ran *after* the files it's meant to verify were last edited within
  the same turn (see the ordering gap below);
- that the test/lint/build was meaningful, complete, or would have caught a regression.

**Masking defense:** `maskReason()` classifies command shapes that can decouple the exit
code from the real result — `||`, bare `|`, `;`, `&`, backticks, `$()`, `if`/`while`,
backgrounding — and downgrades the outcome to `unknown` rather than `success`. `&&` and
redirection (`>`, `2>&1`) are trusted because they cannot hide a nonzero exit for a
successful tool call.

**The ordering gap (P0-1):** a category is satisfied for the rest of a turn the moment
*any* matching receipt with outcome `success` is observed, with zero requirement that the
success came *after* the edit it's meant to cover. `unclaimedReceipts()` buckets a receipt
to a turn by claim-set membership, never by comparing timestamps against edits — and no
hook fires on `Edit`/`Write` at all, so there is no lifecycle event that could even carry
an ordering signal for the category path. Concretely: `npm test` passes, then the agent
edits `src/foo.ts`, then Stop fires — the category contract reads `test: satisfied`. This
is fixed for named checks (below) by construction, not by adding a clock.

## What v2 scoped evidence proves

A named check (`.techybara/config.json`'s `checks` array) declares `inputs` and
`invalidators` — repo-relative globs. `captureScope()` (`report/evidence.ts`) walks the
tree, SHA-256-hashes every matched file's real bytes, and produces a sorted manifest.

**Proves:** *this exact command, run against this exact declared scope, most recently
reported success while every file in that scope had the same content it has right now.*
`evaluateFreshness()` (`report/freshness.ts`) derives this from manifest content equality
alone — it never consults git history, so an out-of-scope commit changes nothing about a
check's freshness.

**Does not prove:**
- correctness of the code, same as v1;
- anything about files outside the declared `inputs ∪ invalidators` — a check with a
  narrow scope will stay `fresh` while a file it doesn't cover changes freely, which is
  correct behavior, not a gap, but is worth stating because it's easy to assume "fresh"
  means "nothing changed."

**Six states**, first-match-wins, defined in `evaluateFreshness()`:

| State | Meaning |
|---|---|
| `missing` | No evidence file exists for this check in this session. |
| `partial` | Evidence exists but is corrupt, from a different session, or was captured with an incomplete scope (walk cap, symlink match, oversized file, empty match set). |
| `failed` | The last recorded run's outcome was `fail`. |
| `unknown` | The last recorded run's outcome or applicability is `unknown` (masked, interrupted, or the scope changed while the command was running). |
| `stale` | The check definition changed, or at least one scoped file's manifest signature differs from the stored one — `invalidatedBy` names exactly which files and how (`added`/`modified`/`deleted`). |
| `fresh` | Same session, trustworthy pass, exact stored capture, exact current capture, matching check-definition digest, byte-identical manifest. All of these, not any of these. |

**Empty-scope fail-closed:** a glob that matches zero files never produces a vacuously
"exact" empty manifest — `captureScope()` marks it `complete: false` explicitly, so it can
never reach `fresh`.

**Symlink fail-closed:** a scope match on a symlink is recorded but never followed or
hashed, which forces `complete: false` on that capture. A check whose only relevant
content lives behind a symlink can never reach `fresh` in this release — disclosed, not
silent.

## What is never persisted, in either system

- Source file contents or bytes (only SHA-256 digests).
- Command output (stdout/stderr/exit text) — the outcome comes from which hook event
  fired, never from parsing anything.
- Raw command text in evidence *records* (v1 never stores it at all; v2's own check
  *configuration* is user-authored and stored in `.techybara/config.json`, the same trust
  class as `protectedPaths` — but `techybara next` does echo a check's configured command
  to the terminal so it can be re-run, which is a disclosed exception, not evidence
  storage).
- Environment variable values.

## Where evidence strength is under-communicated today

The completion contract (`report/contract.ts`) currently reports a single `status`
(`complete`/`incomplete`/`not-applicable`/`not-configured`) with no strength field, so a
category-only contract and a named-check contract render identically. This is the direct
cause of P0-1's misleading green banner. The fix (ADR-0002, `roadmap.md`) adds an explicit
`evidenceStrength` to `CompletionEvaluation` — `exact` when every requirement is a named
check, `observed` when any requirement is still a bare category — and the renderer stops
using an unqualified `✓ complete` for the `observed` case.
