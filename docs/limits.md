# Limits

Being clear about the edges is part of the tool.

## Coverage

| Change | Detected? |
| --- | --- |
| Tracked file modified / added / deleted (uncommitted) | ✅ |
| Staged changes | ✅ |
| Untracked, non-ignored files | ✅ |
| **Changes committed during the session** (working tree ends clean) | ✅ |
| **Gitignored protected files** (e.g. `.env`) added / changed / deleted | ✅ |
| Non-protected gitignored files | ❌ by design |
| Paths matching your `ignorePaths` config | ❌ by design (unless also protected — protected wins) |
| Protected file larger than **64 MB** | ⚠️ compared by size+mtime; report is marked partial |
| Change made and **reverted** within a single turn | ❌ (end-state comparison; see below) |
| Whether a change was made by Claude vs. you vs. your IDE | ❌ not distinguishable |
| **That a test/lint/build command ran, and how it exited** | ✅ observed from the tool result |
| Whether those tests were *meaningful* or covered the change | ❌ not knowable |
| File **contents**, command text, command output | ❌ never stored or displayed |

## What TechyBara cannot see

- **It shows what changed *during the session*, not necessarily what *Claude*
  changed.** Files you edit yourself while a session is open are included, as are
  changes from your IDE, a formatter-on-save, or any other process. TechyBara
  can't tell them apart, and doesn't guess.
- **It can't see changes that were made and then reverted within one turn.** If
  the end state matches the start, nothing is reported. (Across turns it *can*
  now see this: a file changed in turn 1 and restored in turn 2 shows up in the
  turn delta.)
- **It can't verify a command it didn't see run.** Only `Bash` tool calls are
  observed. Something run in your own terminal, in an IDE task, or by a
  pre-commit hook is invisible to it.
- **It can't judge an exit status it can't trust.** `npm test || true` exits 0
  even when tests fail, so TechyBara records `unknown` rather than a pass.
  Anything that can decouple a command's exit status from its real result — a
  pipe, a `;`, backgrounding, `$(…)`, `if` — gets the same treatment. `&&` and
  redirection (`>`, `2>&1`) are exempt for successful tool calls. A failed
  composite command is also `unknown`, because another stage may have failed.
  [shells.md](shells.md) lists every rule and its evidence.
- **It only understands POSIX shell syntax**, which is safe because it only ever
  reads Claude Code's `Bash` tool. It does not analyse `cmd.exe` or PowerShell as
  source shells; a payload whose tool and lifecycle event cannot be confirmed is
  rejected without a receipt.
- **It doesn't show line-level diffs.** It reports *which* files changed and which
  are protected. Use `git diff` for line detail.
- **It is not a defense against an adversarial agent.** TechyBara observes, and at most asks Claude to run a check; an
  agent with shell access could alter TechyBara's own config or state. It's built to
  catch the *unnoticed*, not the *hostile*.
- **Symlinks are not followed** during the protected-path scan.
- **The protected-path scan skips build and cache directories.** The walk never
  descends into `.git`, `node_modules`, `.techybara`, `.next`, `dist`, `build`,
  `out`, `coverage`, `__pycache__`, `venv`, `.venv`, `target`, or `.cache` — these
  aren't where your own secrets live, and skipping them keeps every turn fast. A
  *gitignored* secret inside one of them is not scanned; a git-visible one is still
  caught through git itself.
- **The protected-path scan has a safety limit.** The filesystem walk stops after a
  fixed number of entries so it can't stall a hook on a pathological tree. If a repo
  is large enough to hit that limit, the turn is reported as **partial verification**
  — a visible ⚠️, never silent.
- **State and hook inputs are bounded.** Hook payloads stop at 256 KiB; a session
  retains at most 10,000 receipt files (4 KiB each); the error log stops at 64 KiB;
  state JSON stops at 8 MiB; and stored Markdown stops at 1 MiB. If a receipt or
  report cap affects evidence, the report is visibly marked partial.
- **Linked state paths are refused.** TechyBara rejects a symlink/junction at
  `.techybara` or inside the state path before reading or writing it. This is
  best-effort hardening, not a security boundary: a process that can concurrently
  rewrite the repository can still race filesystem checks.
- **Partial verification is always visible.** Timeouts, internal errors, a
  lost/rebuilt baseline, an unusable git, and an incomplete scan all produce a ⚠️
  message rather than silence. Silence is only ever emitted after a complete
  comparison. (Being outside a git repository is the one deliberate exception:
  there TechyBara no-ops quietly, because there is nothing it could ever say.)
- **A turn that ends in an API error is reported late, not lost.** Claude Code
  fires `StopFailure` instead of `Stop`, and ignores whatever that hook prints —
  so TechyBara cannot speak on such a turn. It deliberately registers no hook
  there, which leaves the turn checkpoint un-advanced, so the *next* successful
  turn reports that turn's changes too rather than swallowing them.

If any of these matter for your use case, that's useful signal — please
[open an issue](https://github.com/mercydeez/techybara/issues).
