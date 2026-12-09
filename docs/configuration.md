# Configuration

`.techybara/config.json` (created by `init`) is optional — the defaults are useful
out of the box:

```json
{
  "protectedPaths": [
    ".env",
    ".env.*",
    "**/.env",
    "**/.env.*",
    "**/*.pem",
    "**/*.key",
    "**/id_rsa*",
    "**/*secret*",
    "**/*credential*",
    "**/.aws/**",
    ".github/workflows/**",
    "**/auth/**"
  ],
  "ignorePaths": [".git/**", "node_modules/**", ".techybara/**", "dist/**", "build/**"],
  "maxFileSizeMB": 5,
  "maxFiles": 2000,
  "requiredChecks": [],
  "enforce": true
}
```

When `init` finds a test command (`package.json` `scripts.test`, pytest, `go.mod`,
`Cargo.toml`) and can track its files exactly, it also writes a `tests` named check
and sets `"requiredChecks": ["tests"]`. `init --no-contract` skips that.

- **`protectedPaths`** — globs surfaced loudly and hashed directly, *even when
  gitignored* (this is how a `.env` change is caught). Protected files are exempt
  from `maxFileSizeMB` and are hashed up to a hard **64 MB** ceiling; beyond that they
  are compared by size+mtime and the report is marked partial.
- **`ignorePaths`** — globs excluded from reports entirely. If a path matches both
  lists, **protected wins** — it is still checked and flagged.
- **`maxFiles`** — above this many changed files, TechyBara degrades to a
  status-only summary instead of hashing everything (keeps hooks fast on huge trees).
  Degraded turns are marked *Partial* — never silent.
- **`requiredChecks`** — optional completion contract. Configure it safely with
  `techybara contract --require test,typecheck` rather than editing JSON by hand.
  See [completion-contracts.md](completion-contracts.md).
- **`enforce`** — when a turn changed files and a required check is still pending,
  the Stop hook sends Claude back once to run it instead of only reporting. No effect
  while `requiredChecks` is empty. Set `false` for report-only. See
  [completion-contracts.md](completion-contracts.md#enforcement).
- **`maxFileSizeMB`** — non-protected files larger than this are noted as changed
  using size+mtime instead of a content hash. This is partial evidence and is
  reported as such.

Globs support `*` (within a path segment), `**` (across segments), and `?`.

A `.techybara/config.json` that exists but fails to parse is treated as `invalid`,
not silently defaulted — see [limits.md](limits.md) and ADR context in
`decisions/0002-named-checks-as-contract-primitive.md`. `techybara status` reports
`config: unreadable` and `techybara next` exits `1` in that case.

See also [named-checks.md](named-checks.md) for the `checks` array.
