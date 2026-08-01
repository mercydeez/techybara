# ADR-0004: Defer the `packages/*` monorepo split

## Status

Accepted (2026-07-26, this session, as a non-decision — explicitly deferring, not
rejecting).

## Context

The engineering brief for this audit suggests a target structure conceptually equivalent
to `packages/core`, `packages/schema`, `packages/cli`, `packages/adapter-claude`,
`packages/test-harness`, while also instructing: "Do not mechanically create a monorepo
if the current repository does not justify it yet. First determine whether modular
boundaries can be established incrementally."

The current repository is a single `src/` tree, ~6.8k lines, zero runtime dependencies,
one package published to npm, one adapter (`hooks/adapter.ts`, already isolated as the
only Claude-Code-aware module). There is no second consumer of `core/` or `report/` that
would benefit from an independent package boundary, and no second adapter yet to prove
what an `adapter-claude` package's real interface should look like (see
`adapter-contract.md`).

## Decision

Do not split into packages during Phase 1. The existing module boundaries
(`hooks/` isolated from `core/`/`report/`, `core/` isolated from CLI concerns) already
provide the *logical* separation a package split would formalize — extracting to a
monorepo now would add tooling overhead (workspace config, cross-package versioning,
publish orchestration) without a second consumer to justify it.

Revisit this decision when either becomes true: (a) a second adapter (Gemini CLI, per
`../product-thesis.md`'s planned order) needs to depend on `core`/`schema` without depending on the
Claude-specific CLI, or (b) an external consumer wants to import the evidence engine
without installing the CLI binary.

## Consequences

- **Positive:** No workspace tooling, no cross-package version-bump choreography, no
  publish-order dependency graph to maintain for a single-package project.
- **Negative:** If a second adapter arrives, this decision will need revisiting — logical
  boundaries exist in the code today, but nothing enforces them at the module-resolution
  level (a future contributor could accidentally import a Claude-specific type into
  `core/` with no build-time boundary to stop them, beyond code review).
