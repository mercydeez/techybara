# Adapter contract

## Status: aspirational — one adapter exists, no formal contract is enforced

`src/hooks/adapter.ts` is Claude Code's adapter today. It is the *only* module in the
codebase that understands Claude Code's hook JSON shape — everything under `core/` and
`report/` is agent-agnostic by construction, which is what makes a second adapter
possible in principle. But there is no `AdapterCapabilities` type, no declaration
mechanism, and no conformance test suite, because a single real adapter is not enough
information to design a good abstraction from. Per `product-thesis.md`'s roadmap guardrails,
Gemini CLI is planned as the next adapter specifically to validate this architecture
before it's formalized further — do not build the general adapter SDK before that.

## What the current (implicit) adapter contract actually requires

Reverse-engineered from what `hooks/adapter.ts` and `init.ts` depend on, since Claude
Code's hook behavior was verified empirically (see the header comment in
`hooks/adapter.ts`: "verified empirically on Windows against Claude Code 2.1.209"):

- **A `SessionStart` event**, carrying `session_id`, `cwd`, and `source`.
- **A `Stop` event** that can emit a `systemMessage` and whose exit code does not block
  the session on 0, but *does* block it on a nonzero exit — this is why every hook path
  unconditionally exits 0 for normal operation.
- **Trusted success/failure signal via which event fires**, not via output parsing:
  `PostToolUse` firing means the tool call succeeded; `PostToolUseFailure` firing means
  it failed. This is the single load-bearing assumption behind v1 receipts — see
  `evidence-model.md`.
- **`tool_input.command` available verbatim** for `Bash` calls, and **`tool_response`/
  `error` deliberately never read** (they can carry command output, which must never
  reach disk).
- **A `tool_use_id` stable across a call's lifecycle**, making receipts idempotent
  against redelivery.
- **`${CLAUDE_PROJECT_DIR}` substituted into a hook's command string and exported into
  its environment**, which is what lets `init` write a project-relative, durable hook
  path instead of an absolute one.
- **No `StopFailure` hook registered deliberately** — it fires when a turn ends in an API
  error, but its output is ignored by the harness, and registering it would advance the
  turn checkpoint incorrectly. See the comment block in `init.ts:50-59`.

## What a future adapter capability declaration would need to express

Not implemented. Recorded here as the shape a second adapter would force a decision on,
per the brief's guidance not to design this in a vacuum:

- trusted success/failure event availability (vs. only observing output, which is a
  strictly weaker evidence source — see `evidence-model.md`'s `trusted` vs `observed`);
- raw command availability (transient vs. never);
- whether `Stop` can block completion (Claude Code: yes, via `decision: "block"` — the
  `enforce` flag depends on it; an adapter without it degrades to report-only);
- session/subagent/worktree lifecycle event availability;
- configuration-change and external-file-change event availability;
- attribution availability (agent vs. human vs. IDE) — Claude Code today provides none of
  this, and TechyBara does not claim it (see `threat-model.md`).

A weaker adapter must produce weaker evidence, never pretend to equivalent guarantees.
This principle exists in `product-thesis.md`/the audit brief today with nothing yet enforcing
it in code, because there is nothing to enforce it *against*.

## Conformance testing

None exists. Will be designed alongside the second adapter, not before.
