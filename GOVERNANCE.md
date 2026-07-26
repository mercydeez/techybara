# Governance

TechyBara is currently maintained by a single maintainer (Atharva Soundankar). This
document is intentionally minimal and honest about that — it is not a BDFL charter
written to sound more established than the project actually is.

## Decision-making

- Product direction is governed by [`PRODUCT.md`](./PRODUCT.md)'s principles and
  non-goals. A proposed feature belongs only if it strengthens evidence, completion, or
  review decisions — see that file before proposing something that doesn't.
- Architectural decisions with lasting consequences are recorded as ADRs under
  [`docs/decisions/`](./docs/decisions/README.md). Not every change needs one — only
  changes that pick between materially different approaches.
- All changes land through pull requests against `main`, which is protected and requires
  the `ci-gate` check (see [`CONTRIBUTING.md`](./CONTRIBUTING.md)).

## Maintainer responsibilities

- Triage issues and PRs in a timely manner (best-effort, no SLA — see
  [`SECURITY.md`](./SECURITY.md) for the one place a response-time expectation is set,
  for vulnerability reports specifically).
- Keep `docs/roadmap.md` current as an honest reflection of known gaps, not a marketing
  document.
- Uphold the [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md).

## Becoming a maintainer

There is no formal process yet — this project is too early for one. Sustained,
high-quality contribution (correct, well-tested, scoped changes; thoughtful issue triage)
is how trust is built in practice. If you're interested, say so in an issue or PR; this
document will be updated with a real process if and when a second maintainer joins.

## Changing this document

Governance changes go through a normal PR like any other change, reviewed against
whether they make the project's actual decision-making process more honest, not less.
