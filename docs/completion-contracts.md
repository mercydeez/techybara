# Completion contracts

A receipt says a check ran. A completion contract turns those receipts into an
actionable gate:

```bash
techybara contract --require test,typecheck,build
techybara verify
```

Any new file change or Git history movement resets every configured **category**
requirement. A trustworthy success clears its category; failure, interruption, a
masked exit, or a missing check leaves it pending. Required checks can be rerun
in a later no-edit turn, so the contract does not force artificial file changes.
If the underlying comparison is partial, the contract cannot claim completion.

`init` sets one up only when it finds a test command it can track (a `tests`
named check — see [configuration.md](configuration.md)); otherwise contracts are
opt-in, because TechyBara cannot know whether a repository has tests, a type
checker, or a build. The available categories are `test`, `typecheck`, `lint`,
`build`, `format`, and `package`.

## Enforcement

A contract the agent never hears about is a report for someone who was watching
anyway. So when a turn **changed files** and a required check is still pending,
the Stop hook answers with Claude Code's `{"decision": "block", "reason": …}`
instead of only a banner: Claude reads which checks are missing and what to run
(`techybara run tests`, or "re-run without the pipe"), runs them, and only then
finishes. The user still gets the usual banner.

It is bounded on purpose:

- **Once per stop.** Claude Code sets `stop_hook_active` when Claude is already
  continuing because of a Stop hook; TechyBara never blocks then, so it cannot loop.
- **Only after a change.** A turn that changed nothing is never sent back, even if
  older work is still pending.
- **Only for what Claude can fix.** An unresolved check id or partial evidence is a
  config or environment problem; those stay in the banner for you.
- **Never output.** The reason names check ids and paths, never command output or
  file contents.

Set `"enforce": false` in `.techybara/config.json` to keep the contract report-only.

## Category vs. named-check evidence

**Category evidence has a real limit, and the contract says so.** A category is
satisfied by *any* trustworthy success observed during the turn — including one
observed *before* a later edit in the same turn. TechyBara has no lifecycle event
for `Edit`/`Write` tool calls, so it cannot see that ordering. A category-only
contract still reports `complete`, but the banner is honest about it:

```
Contract: ? observed (test, typecheck) — ordering vs this turn's edits unproven
```

For a contract that's actually ordering-proof, list a [named check](named-checks.md)
id in `requiredChecks` instead of (or alongside) a category — either by
hand-editing `.techybara/config.json`'s `requiredChecks` array, or once you have
named checks defined. A named-check requirement is satisfied only while
`techybara next` would report it `fresh`: content equality against the exact
bytes right now, re-derived on every evaluation, with no reset bookkeeping and
no ordering assumption to get wrong.

```
Contract: ✓ complete (backend:test)
```

A required id that matches neither a category nor a configured check is never
silently dropped — it stays permanently pending, and the banner tells you to
fix it rather than staying stuck with no explanation.

`techybara verify --json` emits the same portable report document as
`report --json`, including the `completion` verdict — check its
`evidenceStrength` field (`"exact"` vs `"observed"`) if your automation treats
`complete` as a hard gate — while using process exit codes suitable for local
gates and automation.
