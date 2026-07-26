# ADR-0002: Named checks become the completion-contract primitive

## Status

Accepted (2026-07-26, this session). Implementation tracked as roadmap P0-1/P1-6.

## Context

The Phase 0 audit found a confirmed false-green: `evaluateContract()`
(`report/contract.ts:81-102`) satisfies a category requirement (e.g. `test`) the moment
any `success` receipt for that category is observed in the turn, with zero check that the
receipt's command ran *after* the file edits it's meant to cover. `unclaimedReceipts()`
buckets a receipt to a turn by claim-set membership, never by timestamp; no hook fires on
`Edit`/`Write`, so there's no lifecycle event available to even carry an ordering signal
for the category path.

Concretely: `npm test` passes → agent edits `src/foo.ts` → Stop fires → banner reads
`Contract: ✓ complete`. This directly contradicts README's own claims about what the
contract guarantees.

Three options were considered (see the plan approved for this session):

1. **Fail closed for categories** — a same-turn success can never satisfy its
   requirement; the check must be re-observed in a later no-edit turn. Strictly correct,
   but breaking: flips `verify`'s exit code 0→1 for the common edit-then-test-in-one-turn
   flow, for every existing user, with no new capability gained.
2. **Relabel only** — add a caveat to the banner/JSON without changing contract logic.
   Smallest diff, but `verify`'s exit code — the actual CI gate — stays wrong. Rejected as
   insufficient: a caveat nobody reads while `verify` still exits 0 doesn't fix the
   underlying evidence gap.
3. **Named checks become a contract requirement, satisfied iff `evaluateFreshness()`
   returns `fresh`.** Ordering-proof by construction — freshness re-derives from current
   file bytes on every read, so it doesn't matter whether the edit happened before or
   after the check ran; a stale manifest is stale regardless of receipt timestamps.
   Additive: category requirements keep working, keep their current (weaker) exit-code
   behavior, and are explicitly labeled as weaker via a new `evidenceStrength` field.

## Decision

Option 3. `TechyBaraConfig.requiredChecks` accepts named-check ids alongside the six
existing categories. `CompletionEvaluation` gains `evidenceStrength: "exact" | "observed"`
— `exact` only when every requirement is a named check; `observed` when any requirement is
still a bare category. The renderer (`render.ts`, `json.ts`) stops emitting an unqualified
`✓ complete` for the `observed` case — it renders `~ observed` with the ordering caveat
spelled out and a pointer to named checks as the stronger alternative.

This also closes P1-6 (named-check freshness was previously invisible outside `techybara
next`) as a side effect: wiring `evaluateNamedChecks()` into the contract means
`runReport()` needs those results anyway, so surfacing them in the Stop banner and
`report.md` is the same change, not a second one.

## Consequences

- **Positive:** The contract can now make a claim that's actually true — a `fresh` named
  check proves content equality against current bytes, independent of receipt ordering.
  This is also the fix for the structural finding in ADR-0001 (the strong evidence system
  was wired to nothing that enforces completion).
- **Positive:** Non-breaking. No existing `verify` invocation changes exit code for a
  category-only config.
- **Negative:** Two exit-code-relevant contract strengths now coexist
  (`exact`/`observed`), which is one more thing for a consumer parsing `report --json` to
  understand. Mitigated by making the field explicit and documented in
  `docs/evidence-model.md` and `docs/report-schema.md`, rather than left implicit.
- **Follow-up not in this pass:** category requirements are not deprecated or scheduled
  for removal. Whether to eventually require named checks for any `requiredChecks` entry
  is a future product decision (would be breaking), tracked as a roadmap note, not decided
  here.
