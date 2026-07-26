# Architecture Decision Records

ADRs are recorded here when a change picks between materially different approaches, not
for every code change. Numbered sequentially, never renumbered or deleted — a superseded
ADR is marked superseded, not removed.

| ADR | Title | Status |
|---|---|---|
| [0001](./0001-two-evidence-systems.md) | Two evidence systems (v1 receipts, v2 scoped evidence) coexist | Accepted |
| [0002](./0002-named-checks-as-contract-primitive.md) | Named checks become the completion-contract primitive | Accepted |
| [0003](./0003-freeze-scope-guard.md) | Freeze Scope Guard (`scope-guard-pr1`) unmerged during Phase 1 | Accepted |
| [0004](./0004-no-monorepo-split.md) | Defer the `packages/*` monorepo split | Accepted |

## Claim audit appendix

The full 141-claim README audit referenced by `roadmap.md`'s summary was performed
against `main`@`9584ad8` (2026-07-26) by direct inspection of `README.md` cross-referenced
with `src/` and `test/`. Results: 2 contradicted (folded into P0-1, P0-2), 1 incomplete
(P1-7), 1 unverified-not-contradicted (protected-file->64MB fallback), the remainder
verified against existing tests or mechanically (network-surface grep, dependency-count
check). Re-run this audit whenever README claims are added or the evidence model changes
underneath them — it is a manual cross-reference, not an automated check, and should stay
that way until enough of README's claims are machine-checkable to be worth automating.
