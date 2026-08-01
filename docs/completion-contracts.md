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

Contracts are deliberately opt-in: TechyBara cannot know whether every repository
has tests, a type checker, or a build. The available categories are `test`,
`typecheck`, `lint`, `build`, `format`, and `package`.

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
