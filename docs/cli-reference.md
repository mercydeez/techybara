# CLI reference

Generated from `src/cli.ts`'s actual routing table and flag parsing, not from the README.
This is the exhaustive list.

## Install

Requirements: **Node.js ≥ 18.3** and **git**.

```bash
npm install --save-dev techybara
npx techybara init
```

`init` roots each hook at `${CLAUDE_PROJECT_DIR}/node_modules/techybara/dist/cli.js`, so
it survives npm cache cleanup and the project directory moving. It's additive and
idempotent: registers `SessionStart`/`Stop`/`PostToolUse`/`PostToolUseFailure` hooks in
`.claude/settings.json` without touching your existing hooks, writes a default
`.techybara/config.json` if none exists, and adds `.techybara/` to `.gitignore`.

A bare `npx techybara init` with no local install still works, but can only point hooks
at a temporary npx cache path npm may delete at any time — it prints a warning when it
has to do this. Install locally (above) or globally (`npm install -g techybara`) for a
durable setup.

Re-running `npx techybara init` after an upgrade migrates legacy hook entries in place
without duplicating them; `techybara status` tells you if you still need to.

## Command table

`techybara -h|--help|help` and no-args both print usage and exit 0.
`techybara -v|--version|version` prints the version and exits 0.
An unrecognized command prints usage to stderr and exits **2**.

| Command | Flags | Exit codes | Notes |
|---|---|---|---|
| `init` | `--dry-run`, `--no-contract` | 0, 1 (error) | Resolves the git repository top-level, not `process.cwd()` — see roadmap P1-3 (fixed). |
| `uninstall` | `--purge` | 0, 1 | Same resolution as `init`. `--purge` also removes `.techybara/`. |
| `status` | none | always 0 | The only liveness check that exists; not an end-to-end round-trip (see roadmap P2 `doctor` item). |
| `snapshot` | `--hook`, `--session <id>` | always 0 | Hook-invoked; must never fail the session. |
| `report` | `--hook`, `--json`, `--pr`, `--session <id>` | 0; 2 if `--json`/`--pr` combined with each other or `--hook`; 1 on JSON error/timeout | `--hook`, `--json` and `--pr` are mutually exclusive output modes. `--pr` prints a short Markdown receipt for a PR description. |
| `receipt` | `--ok`, `--fail`, `--session <id>` | always 0 | No-op if both or neither of `--ok`/`--fail` given. |
| `contract` | `--require <csv>`, `--clear` | 0, 1 (write fail), 2 (bad args/not a repo) | Categories only today; named-check ids land with roadmap P0-1. |
| `verify` | `--json`, `--session <id>` | 0 complete/not-applicable, 1 incomplete, 2 not-configured/not-evaluable | The CI gate command. |
| `run <check-id>` | positional id, `--session <id>` | passes through the child's exit code; 1 storage-error; 2 config-error | Only module that spawns a check's command. |
| `next` | `--json`, `--session <id>` | 0 all-fresh-or-none-configured, 1 any non-fresh, 2 not-a-repo | Read-only; never writes evidence. |

## Global argument-parsing rules

- Every flag-accepting command validates its args with a strict allowlist
  (`invalidFlags()` in `cli.ts`) — an unknown flag, or a value flag given with no value,
  is rejected with exit 2 rather than silently ignored.
- `--json`, `--quiet`, `--verbose`, `--no-color` are **not** uniformly supported across
  commands — only the flags in the table above are recognized by each command. Do not
  assume a flag exists on a command just because it exists on a sibling command; this
  table is the source of truth.

## Session resolution

Commands that need a session id (`report`, `receipt`, `contract` state reads, `verify`,
`run`, `next`) accept `--session <id>` explicitly; without it, they resolve the most
recently started session recorded in `.techybara/active-session.json`. Outside a git
repository, session-dependent commands return exit 2 with a clear "not a git repository"
message rather than guessing a location.

## What's documented in README but described more precisely here

README's Commands table (see `roadmap.md`'s claim-audit) omits `run`/`next` from the main
table (they're documented separately under "Named checks") and omits `task` entirely.
This file is the complete list.
