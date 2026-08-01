# Architecture

This is a map of what exists, not an aspiration. Every path below is a real file in
`src/`. See [`decisions/`](./decisions/README.md) for why things are shaped this way,
[`evidence-model.md`](./evidence-model.md) for what a receipt or check result actually
proves, and [`roadmap.md`](./roadmap.md) for what's planned but not built.

## Module map

```
src/cli.ts              Command routing table + argv-command dispatch only (~110 lines);
                         each command's implementation lives in src/commands/
src/init.ts              Hook install/uninstall/diagnose; writes .claude/settings.json
src/config.ts             TechyBaraConfig load/defaults + named-check (CheckDefinition) parsing
src/version.ts            VERSION constant, hand-synced with package.json

src/commands/
  shared.ts                flagValue/invalidFlags argv helpers, safeLogError, resolveSessionId,
                            selfCliPath — shared by two or more command modules
  init.ts                   cmdInit, cmdUninstall + repo-root resolution
  report.ts                 cmdSnapshot, cmdReport — the two hook-invoked, timing-critical commands
  receipt.ts                cmdReceipt — the PostToolUse/PostToolUseFailure hot path
  contract.ts               cmdContract, cmdVerify
  check.ts                  cmdRun, cmdNext (named-check freshness)
  task.ts                   cmdTask (start/status) — Scope Guard, see below
  status.ts                 cmdStatus

src/hooks/adapter.ts       The ONLY module that speaks Claude Code's hook protocol

src/core/
  paths.ts                 Every on-disk state path + session-id sanitization
  types.ts                 Snapshot / SnapshotEntry / Checkpoint shapes
  git.ts                   All git shell-outs (execFile, argv arrays, NUL-delimited)
  snapshot.ts              Working-tree capture vs HEAD + baseline write/read
  diff.ts                  Pure snapshot -> snapshot delta, signatures, fingerprint
  protected.ts              Direct filesystem walk for protected globs (gitignored secrets)
  glob.ts                  Dependency-free glob -> RegExp (*, **, ?)
  category.ts               Ordered path -> FileCategory risk table
  session.ts                active-session.json read/write
  fsutil.ts                 Atomic writes, state-path safety, O_EXCL lock
  workspace.ts               Full-universe filesystem capture (Scope Guard PR1; see below)
  task.ts                    Scope Guard task lifecycle (PR1; see below)

src/report/
  run.ts                    Stop-hook orchestrator: lock, baseline, capture-once-diff-twice,
                             checkpoint, suppression
  receipt.ts                 v1 evidence: command classification, verdict logic, receipt I/O
  render.ts                  One-line systemMessage + full Markdown report
  json.ts                    report --json public schema (schemaVersion 1)
  contract.ts                 Completion-contract evaluation + per-session contract.json
  evidence.ts                 v2 evidence: scope walk, SHA-256 manifests, digests, I/O
  freshness.ts                Pure freshness state machine + evaluateNamedChecks I/O wrapper
  execcheck.ts                Spawns a named check; pending -> final evidence lifecycle
```

`src/hooks/adapter.ts` is the single seam for future agents: it is the only module that
knows Claude Code's hook JSON shape. Everything under `core/` and `report/` is
agent-agnostic by construction — no other file imports Claude Code-specific types.

**`core/workspace.ts` and `core/task.ts`** are complete, tested code with no consumer
yet: the command that would use them (`techybara scope`) does not exist. Merged upstream
as PR #19 ("PR1 of the Scope Guard MVP"), so they're present on `main` — but `task
start`/`task status` remain undocumented in README/CHANGELOG and untested through
`scripts/dogfood.mjs`. See [`roadmap.md`](./roadmap.md) P1-7 and ADR-0003.

## Two evidence systems

TechyBara currently has two independent verification-evidence pipelines. This is the
single most important architectural fact in the codebase — nearly every other design
question follows from it. See ADR-0002 for the reasoning and the plan to reconcile them.

| | v1 receipts | v2 scoped evidence |
|---|---|---|
| Code | `report/receipt.ts` -> `.techybara/sessions/<id>/receipts/` | `report/evidence.ts` + `freshness.ts` -> `.techybara/sessions/<id>/evidence/` |
| What it binds to | A category (`test`, `lint`, `build`, ...) | An exact SHA-256 manifest of the check's declared input/invalidator globs |
| Trust basis | Which Claude Code hook event fired (`PostToolUse` vs `PostToolUseFailure`) for a `Bash` call | Content equality between the manifest recorded at pass time and the manifest on disk now |
| Consults git history? | No (git only used for the session/turn delta) | Never, by design (`scopeDigest` explicitly excludes HEAD) |
| Proves result is still valid after a later edit? | **No** — a category is satisfied the moment any matching command succeeds, with no ordering guarantee against subsequent edits (see ADR-0002) | **Yes** — freshness is re-derived from current bytes on every read |
| Reachable from | Stop-hook banner, `report`, `verify`, the completion contract | `techybara run <id>` and `techybara next` only |

## Data flow: one turn

```
SessionStart hook
  -> techybara snapshot --hook
  -> captureSnapshot()            (core/snapshot.ts)
  -> write sessions/<id>/baseline.json

Bash tool call (agent runs a command)
  -> PostToolUse / PostToolUseFailure hook
  -> techybara receipt --ok|--fail
  -> classifyCommand() + decideOutcome()   (report/receipt.ts)
  -> write sessions/<id>/receipts/<tool_use_id>-<ok|fail>.json
     (category + outcome only — never command text, never output)

Stop hook
  -> techybara report --hook
  -> runReport()                   (report/run.ts)
     1. acquire session lock
     2. load or establish baseline
     3. captureSnapshot() ONCE
     4. diff against checkpoint (turn delta) and baseline (session delta)
     5. mergeCommittedChanges() if HEAD moved during the session
     6. read receipts written since the last claimed checkpoint
     7. evaluateContract()          (report/contract.ts)
     8. renderOneLine() / renderMarkdown()   (report/render.ts)
     9. write report.md, advance checkpoint.json
  -> emit { systemMessage } on stdout, always exit 0
```

`techybara run <check-id>` and `techybara next` are a parallel, manually-invoked path
that never touches this Stop-hook flow today — see ADR-0002 for why that's a P0 finding,
not a design choice.

## Trust boundaries

- **Hook stdin is attacker-controlled input.** `readHookInput()` (`hooks/adapter.ts`)
  bounds it to 256 KiB before parsing and rejects malformed/oversized/timed-out input
  rather than falling back to a guessed session.
- **`.techybara/config.json` is user-authored, not attacker input**, but it is also not
  validated to the standard of "must exist and parse or the tool refuses to run" — see
  the P0-2 finding in `roadmap.md`.
- **State paths are constrained to `<repo>/.techybara`.** `assertSafeStatePath()`
  (`core/fsutil.ts`) rejects any resolved path that escapes that root or crosses a
  symlink/junction anywhere in its ancestry. Documented as best-effort TOCTOU hardening,
  not a security boundary against a co-resident attacker with write access.
- **TechyBara does not defend against an adversarial agent with shell access.** An agent
  that wanted to could rewrite `.techybara/config.json` or delete evidence between turns.
  This is out of scope by design (see [`threat-model.md`](./threat-model.md)) —
  TechyBara's job is to make *honest* agent behavior legible, not to contain a hostile one.

## Process boundaries and concurrency

- **Locking**: `acquireLock()` (`core/fsutil.ts`) is an O_EXCL file lock per session,
  judged stale by file mtime (not trusted file contents) after `LOCK_STALE_MS` (10s —
  twice the 5s watchdog every process arms). A caller that loses the lock race must skip
  its read-modify-write, never proceed unlocked.
- **Atomicity**: every `.techybara/` write goes through `writeStateFileAtomic()` — write
  to a sibling temp file, `renameSync` over the target. Rename is atomic within a
  directory on both POSIX and Windows.
  the pending-then-final pattern in `execcheck.ts` are the two places this matters most:
  a crash between the two writes must never leave an earlier pass looking current, and in
  both cases it doesn't, because the earlier record is only ever replaced by a
  fully-written successor.
- **Turn attribution is claim-based, not clock-based**: `unclaimedReceipts()`
  (`report/receipt.ts`) buckets a receipt to the first turn whose Stop hook observes it
  unclaimed, via set membership against `checkpoint.claimedReceipts` — never by comparing
  timestamps. This is what makes concurrent/parallel Bash tool calls attribute correctly,
  and it is also the direct cause of the P0-1 ordering finding (see ADR-0002): claim-based
  attribution proves *which turn* a receipt belongs to, never *when within that turn*
  relative to an edit.

## What is NOT built (do not assume otherwise)

- No packages/ monorepo split. Everything lives in one `src/` tree; the brief's suggested
  `packages/core` / `packages/cli` / `packages/adapter-claude` layout has not been
  justified by the current single-adapter, single-package reality (see ADR-0004).
- No normalized cross-agent event model (`SessionStarted`, `ToolSucceeded`, etc). Only
  `hooks/adapter.ts` understands events at all, and it understands exactly Claude Code's
  shape.
- No adapter capability declaration, because there is exactly one adapter.
- No `techybara doctor`, no `techybara inspect`, no `techybara export`, no observe/enforce
  mode split. `techybara status` is the only liveness check that exists today, and it
  checks installation health, not an end-to-end write/read/hook round-trip.
