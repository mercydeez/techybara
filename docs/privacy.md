# Privacy & security

- **No network at runtime.** TechyBara makes no HTTP requests, no telemetry, no
  analytics, no update checks — there is no networking code to disable. (Installing
  through npm may contact the npm registry; the installed hooks run only local code.)
- **File contents are never stored or displayed.** Reports contain paths, change
  kinds, and (internally) git blob hashes — never the bytes inside a file. Git may
  read a file's bytes transiently to compute a hash, but those bytes are not retained
  or included in any report. A flagged `.env` tells you it changed; it never shows
  you what's in it.
- **Command text is never stored.** TechyBara classifies a Bash command in memory
  and keeps only the resulting category. The command itself is discarded, because
  commands carry secrets — `curl -H "Authorization: Bearer …"` is a credential in
  a command line.
- **Command output is never read.** Not stdout, not stderr, not an exit code. A
  receipt's outcome comes from *which* lifecycle event Claude Code fired
  (`PostToolUse` = the tool call succeeded, `PostToolUseFailure` = it failed), so
  there is no reason to look at the output at all.
- **Environment variables are never touched.**
- **Reports can name sensitive paths**, so `init` gitignores `.techybara/` for you.
  Keep it that way.
- **Zero third-party runtime dependencies.** The published package is TypeScript
  compiled to plain Node — small enough to read end to end yourself.

## What's in `.techybara/`

Everything TechyBara persists, and nothing else:

| Path | Contents |
| --- | --- |
| `config.json` | Your configuration, including optional required checks. |
| `active-session.json` | Bounded pointer to the most recently started session; no prompt or source content. |
| `error.log` | Bounded timestamped internal errors, so a failure is never silent. |
| `sessions/<id>/baseline.json` | Per-path git status codes and **blob hashes** as of session start. Hashes, never bytes. |
| `sessions/<id>/checkpoint.json` | The same shape, as of the end of the last turn, plus a turn counter. |
| `sessions/<id>/receipts/*.json` | One per observed verification, keyed by tool-use id when available: `{version, category, outcome, at, durationMs?, reason?}`. No command, no output. |
| `sessions/<id>/receipts-truncated` | Sticky marker that receipt retention hit its cap; later reports remain visibly partial. |
| `sessions/<id>/report.md` | The bounded rendered human report — paths and change kinds. |
| `sessions/<id>/last-reported.json` | A single hash used to suppress repeat banners. |
| `sessions/<id>/contract.json` | Required categories still pending after the latest session change. |

The dogfood harness sweeps this whole directory for secret values, command text,
and file contents on every CI run, on Linux and Windows. If you find something in
there that shouldn't be, that's a security bug — please
[report it privately](../.github/CONTRIBUTING.md#reporting-security-sensitive-findings).
