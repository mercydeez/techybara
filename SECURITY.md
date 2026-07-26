# Security Policy

## Supported versions

TechyBara is pre-1.0 (`status: experimental`). Security fixes are made against the latest
published npm version only; there is no long-term-support branch.

## Reporting a vulnerability

**Do not open a public GitHub issue with exploit details, and never paste secrets,
`.env` contents, keys, or tokens anywhere public** — including in a private report, if it
can be avoided; describe the impact and reproduction steps without including the
sensitive material itself.

Preferred: use [GitHub's private vulnerability reporting](https://github.com/mercydeez/techybara/security/advisories/new)
for this repository.

If that's unavailable to you, open a minimal public issue asking for a private contact
channel, or reach the maintainer through their GitHub profile, and share specifics
privately from there.

You should expect an initial response within a few days. This is a single-maintainer
project (see `GOVERNANCE.md`) — please be patient, and feel free to follow up if you
haven't heard back after a week.

## What's in scope

- Any way TechyBara could persist, log, or transmit source file contents, command output,
  command text, environment variable values, or secret material it claims never to store
  (see `docs/evidence-model.md` and `docs/threat-model.md` for exactly what those
  guarantees are).
- Any way a crafted hook payload, config file, or repository state could crash a hook in
  a way that blocks a Claude Code session (the hard "always exit 0 on the hook path"
  requirement — see `src/hooks/adapter.ts`).
- Any way TechyBara's own state (`.techybara/`) could be written outside its intended
  directory, per `assertSafeStatePath()` in `src/core/fsutil.ts`.
- Supply-chain concerns in the published npm package (TechyBara ships zero runtime
  dependencies by design — a change to that should itself be treated as security-relevant).

## What's explicitly out of scope

TechyBara's threat model (`docs/threat-model.md`) does not defend against an adversarial
agent with unrestricted shell access to the repository it's observing — such an agent can
already do far more damage directly than by tampering with TechyBara's local evidence log.
Reports in this category are welcome as roadmap input but won't be treated as security
vulnerabilities requiring an out-of-band fix.
