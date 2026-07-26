# ADR-0003: Freeze Scope Guard (`scope-guard-pr1`) unmerged during Phase 1

## Status

Superseded (2026-07-26, same session). The freeze below was a *local* holding
pattern for cutting this branch's P0/P1 work cleanly; it was never a proposal
to hold back the already-open Scope Guard PR itself. `origin/main` merged that
PR (`85792b4`, #19) independently, and this branch has since been rebased onto
that `origin/main` — so as of this commit, Scope Guard is no longer frozen out
of this branch's history. The reconciliation cost flagged below has been paid.
What's still true and still open: `techybara task start`/`task status` remain
undocumented (no README/CHANGELOG entry) and untested through the packaged
dogfood harness — tracked as roadmap P1-7, now simply "on this branch" rather
than "on a branch this one hasn't merged."

## Original decision record (2026-07-26, earlier the same session)

## Context

Branch `scope-guard-pr1` (commit `db793de`) adds `core/workspace.ts` (a full-universe
filesystem capture engine, gitignored files included) and `core/task.ts` (a task
lifecycle: `techybara task start|status`), plus 1,276 lines total including tests. Per the
commit message, this is explicitly "PR1 of the Scope Guard MVP: capture + task lifecycle
only" — the consuming command, `techybara scope`, is stated to land in a separate PR2 and
does not exist anywhere in the tree.

Consequence: the commands and state this branch ships are consumed by nothing, absent
from README, absent from `CHANGELOG.md [Unreleased]`, and absent from the packaged
dogfood harness (roadmap P1-7).

Separately, `origin/main` was found (at implementation start) to have already merged this
work as PR #19 (`85792b4`), one commit ahead of the local `main` this session's audit was
performed against (`9584ad8`).

## Decision

The P0 evidence-hardening work in this session (ADR-0002, and the config-validation fix)
branches from local `main`@`9584ad8` — before Scope Guard — not from `origin/main`'s tip.
This keeps the P0/P1 evidence fixes decoupled from an unfinished, undocumented feature, so
neither blocks the other's review.

This is a **local, temporary** freeze, not a rejection of Scope Guard or a request to
revert the upstream merge. `origin/main` already contains it; this branch will owe a merge
or rebase against that reality before it can land back onto `origin/main`. That
reconciliation is out of scope for this session and is tracked in `roadmap.md` under
P1-7, not solved here.

## Consequences

- **Positive:** P0-1/P0-2 fixes are reviewable and mergeable independently of Scope
  Guard's completion status.
- **Negative:** This branch will require a merge/rebase against `origin/main` (which
  already has Scope Guard) before it can be merged upstream — an explicit, tracked cost,
  not a surprise.
- **Not decided here:** whether Scope Guard should be finished (PR2), documented as-is, or
  reworked. That's a product decision for whoever picks up P1-7.
