# ADR-0001: Two evidence systems coexist

## Status

Accepted (already implemented; this ADR documents an existing decision made across
commits `141e0da` through `9584ad8`, formalized retroactively by the Phase 0 audit).

## Context

TechyBara shipped v1 receipts (category-level, lifecycle-observed, unscoped) as its first
evidence mechanism. Verification freshness (v2 scoped evidence, content-addressed,
ordering-proof by construction) was added later as "Milestone 1" per
`docs/RFC-verification-freshness.md`, explicitly as an additive layer, not a replacement.

The RFC's own rejected-alternatives section considered reusing `Snapshot`/dirty-status for
scope manifests, and coupling the scope walker to `core/protected.ts`. Both were rejected
because they'd couple freshness's correctness to modules whose job is different (git-dirty
tracking, secret detection) — a future change to either would then silently change
freshness semantics.

## Decision

Keep v1 receipts and v2 scoped evidence as two genuinely separate systems: separate
directories (`receipts/` vs `evidence/`), separate schema versions, separate read paths.
No shared schema, no migration path required in either direction. `evaluateFreshness()`
never reads a v1 receipt; the category contract never reads v2 evidence — until this
audit's fix (ADR-0002).

## Consequences

- **Positive:** Each system stays simple and independently reasoned-about; the RFC's
  stated goal (a narrower, more precise second layer that doesn't destabilize the first)
  was achieved.
- **Negative, now fixed by ADR-0002:** Nothing connected the strong system to the
  mechanism (the completion contract) that actually gates a session as "done." The
  Phase 0 audit's P0-1 finding is a direct consequence: the contract could only ever be
  as strong as v1 receipts, which are not ordering-proof.
- **Ongoing cost:** two evidence directories, two schema versions, two sets of read/write
  code to maintain. Accepted as the price of not coupling unrelated concerns per the
  RFC's original reasoning — revisit only if a third evidence system is proposed, at
  which point unification becomes worth the coupling risk.
