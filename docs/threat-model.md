# Threat model

## What TechyBara defends against

**An honest agent whose narrative drifts from reality.** The core threat is not
malice — it's an agent (or a tired developer) that believes work is done, verified, or
scoped correctly when the filesystem or the lifecycle events say otherwise. TechyBara's
entire design is optimized for this: independent observation, content-addressed
comparison, fail-closed uncertainty.

**Accidental secret exposure through gitignored paths.** `git status` and `git diff`
never mention a gitignored `.env`. `core/protected.ts` walks the working tree directly,
outside git's visibility, specifically to catch this class of change. Protected-path
hashes are recorded; contents never are.

**Silent partial evidence.** A truncated scan, a capped manifest, an oversized file, a
corrupt evidence record, an unreadable config — every one of these is designed to produce
a visible `partial`/`unknown` state rather than being silently dropped or silently
treated as success. (P0-2 in `roadmap.md` is a real gap in this guarantee, not a
design intent — it's being fixed.)

## What TechyBara does not defend against, by design

**An adversarial agent with unrestricted shell access.** Anything with `Bash` access can:
- rewrite `.techybara/config.json` to weaken or disable protected-path patterns;
- delete or corrupt files under `.techybara/sessions/<id>/` between turns;
- run a command engineered to look like a different category than it is;
- exhaust the session's receipt/manifest caps to force a benign-looking `partial` state
  instead of a suspicious one.

None of these are hardened against. TechyBara's threat model assumes the agent process
is not hostile to the tool that's observing it — the tool's job is to make an *honest*
agent's behavior legible to the user, not to contain a *hostile* one. A determined
attacker with shell access in the repository has far more direct ways to cause harm than
tampering with a local evidence log.

**Attribution between agent, human, IDE, or another process.** TechyBara sees "this file's
content differs from the session baseline." It never claims to know *who* changed it.
This is stated as `unavailable` for the relevant fields, not silently omitted.

**Tampering after the fact.** Evidence records are not signed or hash-chained today.
Anyone with filesystem write access to `.techybara/` can edit a receipt or evidence file
directly. This is why the README avoids the word "attestation" — that word implies
tamper-resistance TechyBara does not yet provide. See ADR notes on future signature
extension points in `docs/report-schema.md`'s versioning section.

**Correctness of the code under test.** A `fresh` named check proves content equality
against a scope, not that the scope's tests are meaningful, complete, or would catch a
real regression. Stated everywhere this could be misread (README, evidence-model.md).

**Network-based threats.** There is no network code to attack — verified mechanically:
no `node:http`, `node:https`, `node:net`, `node:tls`, or `node:dns` import exists
anywhere in `src/`. The only external processes spawned are `git` (argv arrays, never a
shell string) and, for `techybara run`, the user's own configured check command (via
`shell: true`, because check commands are user-authored shell snippets by design — the
same trust class as an npm script).

## TOCTOU and filesystem race disclosure

`assertSafeStatePath()` (`core/fsutil.ts`) rejects a state path that lexically escapes
`.techybara/` or crosses a symlink/junction anywhere in its ancestry, checked via `lstat`
per path segment. This is explicitly documented as best-effort: Node has no portable
`openat(O_NOFOLLOW)`, so a concurrent filesystem attacker (one with write access to the
repository at the same time TechyBara is writing) can in principle race the check and the
write. This is not treated as a security boundary against such an attacker — only as
hardening against accidental symlink/junction misconfiguration.

## Locking is not a security boundary

`acquireLock()` (`core/fsutil.ts`) prevents two TechyBara processes from corrupting each
other's read-modify-write cycle. It is a correctness mechanism (see `architecture.md`'s
concurrency section), not a defense against a hostile concurrent writer — a process that
deletes the lock file directly bypasses it entirely.

## Reporting a vulnerability

See [`SECURITY.md`](../.github/SECURITY.md).
