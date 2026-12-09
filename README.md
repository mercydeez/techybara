<div align="center">

<img src="https://raw.githubusercontent.com/mercydeez/techybara/main/assets/techybara.png" alt="TechyBara — a capybara developer inspecting file changes" width="220" />

# TechyBara

*Don't trust the agent summary. Verify the run.*

[![npm](https://img.shields.io/npm/v/techybara.svg)](https://www.npmjs.com/package/techybara)
[![CI](https://img.shields.io/github/actions/workflow/status/mercydeez/techybara/ci.yml?branch=main&label=CI)](https://github.com/mercydeez/techybara/actions/workflows/ci.yml)
[![node: >=18.3](https://img.shields.io/badge/node-%3E%3D18.3-brightgreen.svg)](https://nodejs.org)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

**386 tests · 3 OS × 4 Node versions · zero runtime dependencies · no network calls**

</div>

---

Claude Code says "done, all tests pass." TechyBara checks that against git, the
filesystem and Claude Code's own tool events — **it never reads the agent's
prose as evidence** — and when the tests haven't passed since the last change,
it tells **Claude**, not just you:

```text
TechyBara: you changed files, but these required checks have not passed since that change:
- tests (stale — src/auth/session.ts modified): run `node ".../techybara/dist/cli.js" run tests`
Run them, fix whatever fails, then finish. Do not weaken, skip or delete tests to get a pass.
```

Claude runs them, and only then finishes. What it catches:

- **Tests that ran before the last edit**, never ran, or ran as `npm test | tail`
  so the exit code meant nothing.
- **Tests that pass because they were changed.** A green run in a session that
  also modified or deleted existing test files is flagged for review.
- **Secrets git won't show you.** A `.env`, a private key or a credential file is
  gitignored, so `git diff` stays silent when it changes. TechyBara watches those
  paths by content hash, without ever reading them out.

```bash
npm install --save-dev techybara && npx techybara init
```

`init` registers the hooks and, if it finds your test command (npm, pytest, go,
cargo), requires it after every change. `--no-contract` skips that;
`"enforce": false` in `.techybara/config.json` keeps it report-only. Details:
[the CLI reference](docs/cli-reference.md#install).

Then use Claude Code as usual. A turn that TechyBara fully verified and found
unchanged produces **no output** — silence means "checked, nothing differs,"
never "didn't look." Otherwise you get one line:

```text
🦫 ⚠️ Sensitive paths changed this turn: .env · ⚠️ Tests passed, but existing test files changed (1 modified) · Turn: 4 files changed (1 added, 2 modified, 1 deleted) · Session: 4 files differ from baseline · Contract: ✗ incomplete — missing: tests (missing) · Verification: ✓ test
↳ Next: review sensitive-path changes (contents are not retained or shown) · Details: `techybara report`
```

## Put the receipt in the PR

The reviewer who didn't watch the session needs this most:

```bash
npx techybara report --pr | gh pr create --body-file -
```

```markdown
### 🦫 TechyBara receipt

- **Files:** 4 files changed (1 added, 2 modified, 1 deleted) — Source 3, Tests 1
- **Required checks:** ✓ tests · observed runs: ✓ test
- **⚠️ Sensitive paths changed** (contents not shown): `.env`
- **⚠️ Existing test files changed while tests passed:** `src/a.test.ts`
```

## Three facts of different strength

Keeping these apart is the entire product:

1. **Observed file changes** — the working tree differs from the session
   baseline. Measured by content hash. Solid.
2. **Observed command execution** — a command TechyBara classified as
   verification ran, and *the harness* reported the tool call as succeeding.
   Solid, but narrower than it sounds.
3. **Proof the change is correct** — TechyBara **cannot** provide this and
   does not pretend to.

A `✓ test` means *a command that looked like a test ran and the harness said it
exited cleanly*. Not that the tests were good, complete, or relevant.
`npm test || true` exits 0 even when tests fail, so that records `? unknown`,
never a pass — as does anything else that can decouple exit status from result.

**Why we can trust that.** Claude Code fires `PostToolUse` only after a tool
call *succeeds*, and `PostToolUseFailure` only after one *fails* — documented,
and verified by running a real session against Claude Code and capturing what
actually arrived. TechyBara never parses output; the outcome is decided by
which event fired, which is also what lets it ignore stdout entirely.

Full limits, including what a masked/piped exit status does and doesn't prove:
**[docs/limits.md](docs/limits.md)**.

## How it works

```text
SessionStart ──► capture baseline ──► .techybara/sessions/<id>/baseline.json

Bash tool call
   ├── PostToolUse         (fires only on success)
   └── PostToolUseFailure  (fires only on failure)
              └──► classify the command, keep only the category
                   (never the command text, never the output)

Stop hook ──► capture ONCE, diff TWICE
                ├── vs. checkpoint.json  →  what changed this turn
                └── vs. baseline.json    →  what changed this session
              ──► evaluate completion contract
              ──► files changed and contract unmet?  tell Claude what to run (once per stop)
              ──► otherwise: silent | one-line summary | visible ⚠️ partial
```

## Completion contracts

A receipt says a check ran. A completion contract turns those receipts into an
actionable gate:

```bash
techybara contract --require test,typecheck,build
techybara verify
```

`verify` exits `0` only when every required category or [named check](docs/named-checks.md)
is satisfied by trustworthy, ordering-proof evidence — not by a same-turn
success that happened to run before a later edit. While a contract is set, the
Stop hook sends Claude back once to satisfy it after any change (see
[Enforcement](docs/completion-contracts.md#enforcement)). Details, including the
`evidenceStrength: "exact" | "observed"` distinction: **[docs/completion-contracts.md](docs/completion-contracts.md)**.

## Engineering notes

The parts worth reading if you're evaluating the design rather than using it:

| Document | What's in it |
| --- | --- |
| [Engineering notes](docs/engineering-notes.md) | Why I made these calls, and the one I'd undo |
| [Architecture](docs/architecture.md) | Module map, trust boundaries, concurrency model, and what is deliberately *not* built |
| [Decision records](docs/decisions/README.md) | 4 ADRs, including the two-evidence-systems split and why the monorepo was rejected |
| [Evidence model](docs/evidence-model.md) | What a receipt or a fresh check actually proves |
| [Threat model](docs/threat-model.md) | Explicitly *not* a defense against an adversarial agent, and why |
| [Testing strategy](docs/testing-strategy.md) | Why `npm run dogfood` drives the packed tarball rather than importing `src/` |
| [Roadmap](docs/roadmap.md) | Open findings, ranked, with acceptance criteria |

## Documentation

- **[CLI reference](docs/cli-reference.md)** — install, every command, every flag
- **[Configuration](docs/configuration.md)** — protected paths, ignore rules, budgets
- **[Named checks](docs/named-checks.md)** — verification freshness by content equality
- **[Completion contracts](docs/completion-contracts.md)** — turning receipts into a gate
- **[Limits](docs/limits.md)** — everything TechyBara cannot see
- **[Privacy & security](docs/privacy.md)** — what's stored, what never is
- **[Report schema](docs/report-schema.md)** — the `--json` contract

## Development

```bash
npm ci
npm run typecheck
npm run lint
npm run build
npm test
npm run verify-pack   # inspects the real tarball's contents
npm run dogfood       # installs the tarball in a throwaway repo and drives the hooks
```

`npm run dogfood` is the one that matters most: it exercises the **packaged**
CLI end to end rather than importing `src/`, because a green unit suite proves
the modules work, not that what users install works. See
[.github/CONTRIBUTING.md](.github/CONTRIBUTING.md#dogfooding) for the manual
dogfooding loop — TechyBara is developed with TechyBara watching.

## Status

TechyBara is an experiment, single maintainer, used daily on its own
development. The most useful thing you can do is tell me whether it earns its
place in your workflow — bug reports, a story where it caught a change you
hadn't noticed, or a limitation that actually got in your way — via
[GitHub issues](https://github.com/mercydeez/techybara/issues).

Release history: [CHANGELOG.md](./CHANGELOG.md). Product thesis, target user,
and kill criteria: [docs/product-thesis.md](docs/product-thesis.md).

## License

MIT © 2026 Atharva Soundankar. See [LICENSE](./LICENSE).
