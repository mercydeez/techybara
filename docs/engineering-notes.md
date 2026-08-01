# Engineering notes

Decisions I made on this project and what they cost. The formal ADRs in
[`decisions/`](./decisions/README.md) record the *what*; this is the *why I
went that way and what I'd do differently*.

## Why observed lifecycle events instead of parsing output

The obvious design is to read a command's stdout and decide whether the tests
passed. I rejected it for two reasons that took me a while to separate.

The first is privacy: command output carries secrets, and a tool that reads
stdout has to be trusted not to store it. Not reading it at all is a
*structural* guarantee, not a promise — there is no code path that could leak
what was never read.

The second is that output parsing does not actually work reliably. Every test
runner formats differently, and the formats change. Claude Code fires
`PostToolUse` only on success and `PostToolUseFailure` only on failure, so the
outcome is already decided by *which event arrived*. I verified this against a
live Claude Code session rather than trusting the docs, because the whole
product rests on it — see the "How we know that's true" section of the
README.

The cost: I can only see `Bash` tool calls. Anything you run in your own
terminal is invisible. That limit is documented rather than papered over
(see `docs/limits.md`).

## The mistake I'd undo: shipping two evidence systems

`report/receipt.ts` (v1, category-based) and `report/evidence.ts` +
`freshness.ts` (v2, content-hash-based) are two independent pipelines that
prove different-strength facts. I built v2 because v1 could not prove a check
ran *after* an edit, but I shipped v2 as a parallel surface (`techybara run` /
`next`) instead of folding it into the same contract v1 already gated.

The result was a real correctness bug: `techybara verify` could report
`✓ complete` for a turn where the agent edited a file *after* its last passing
test run, with zero evidence the edit didn't break anything. I found it in a
self-audit of my own README's claims against the code, not from a test — the
existing tests all passed, because they asserted the behavior I had built
rather than the behavior I had promised. See ADR-0002 and the P0-1 entry in
`docs/roadmap.md`.

What I'd do differently: build the strong primitive first and let the weaker
one be an explicitly-labeled fallback, rather than shipping the weak one and
bolting the strong one on alongside it.

## Auditing my own claims against my own code

Before a release I extracted every concrete factual claim from README (141 of
them) and checked each against `src/` and `test/`. Two were contradicted by
the code, one was incomplete. All three became roadmap findings; the two P0s
are fixed (see `docs/roadmap.md`, `docs/decisions/README.md`'s claim-audit
appendix).

This is the practice I'd most want to bring to a team. A README is a
specification that nothing enforces by default, and for a tool whose entire
pitch is "don't trust the summary, verify the run," an unverified README is
the one failure I couldn't argue my way out of.

## What I'd build next, and what I killed

Next: fold the v1/v2 evidence split into one model so there's one answer to
"was this verified," not two of different strength (ADR-0002 already lays out
the plan).

Killed: a `packages/*` monorepo split (ADR-0004 — one adapter doesn't justify
three packages), a hosted dashboard, and any cloud component. This tool's
value is that it makes no network calls at runtime; a hosted version would be
a different product with a different threat model.
