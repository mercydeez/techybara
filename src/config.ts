// Configuration types and defaults for TechyBara.
// The defaults are intentionally useful with zero configuration: a fresh
// `techybara init` protects common secret/credential/CI paths out of the box.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  assertSafeStatePath,
  ensureSafeStateDirectory,
  writeStateFileAtomic,
} from "./core/fsutil.js";
import { stateDir } from "./core/paths.js";
import { maskReason, shellCode, type VerificationCategory } from "./report/receipt.js";

export interface TechyBaraConfig {
  /** Glob patterns whose matches are surfaced loudly and hashed directly (even when gitignored). */
  protectedPaths: string[];
  /** Glob patterns skipped entirely by the snapshot engine (noise, huge trees). */
  ignorePaths: string[];
  /** Files larger than this are recorded by size+mtime instead of content hash. */
  maxFileSizeMB: number;
  /** Above this many changed files, degrade to a status-only summary. */
  maxFiles: number;
  /**
   * Requirements the completion contract must observe before it can report
   * `complete`. Each entry is either a category name (e.g. "test" — weak,
   * ordering-unproven evidence, see docs/evidence-model.md) or a named-check
   * id from this same file's `checks` array (strong, ordering-proof-by-content
   * evidence). Validated leniently here (non-empty strings, deduped) — whether
   * a given entry actually resolves to a category, a check, or neither is
   * decided at evaluation time in report/contract.ts, where both category and
   * check definitions are available together; an unresolved id is never
   * silently dropped, it stays permanently pending and is surfaced as
   * `unresolvedRequirements`.
   */
  requiredChecks: string[];
  /**
   * When the turn changed files and a required check is still pending, the
   * Stop hook sends Claude back (once) to run it instead of only telling the
   * user. Has no effect while `requiredChecks` is empty, so configuring a
   * contract is the opt-in; set false to keep the contract report-only.
   */
  enforce: boolean;
}

export const DEFAULT_PROTECTED_PATHS: readonly string[] = [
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
  "**/auth/**",
];

export const DEFAULT_IGNORE_PATHS: readonly string[] = [
  ".git/**",
  "node_modules/**",
  ".techybara/**",
  "dist/**",
  "build/**",
];

export function defaultConfig(): TechyBaraConfig {
  return {
    protectedPaths: [...DEFAULT_PROTECTED_PATHS],
    ignorePaths: [...DEFAULT_IGNORE_PATHS],
    maxFileSizeMB: 5,
    maxFiles: 2000,
    requiredChecks: [],
    enforce: true,
  };
}

/** Final denial-of-service guard; config.json should be small. */
const MAX_CONFIG_FILE_BYTES = 256 * 1024;

export type ConfigDocument =
  | { kind: "absent" }
  | { kind: "invalid"; reason: string }
  | { kind: "ok"; raw: Record<string, unknown> };

/**
 * Single read+parse of `<top>/.techybara/config.json`, shared by every config
 * reader below. Distinguishes "no config file" (`absent`, silently defaultable)
 * from "a config file exists but could not be read as policy" (`invalid`,
 * which callers must surface — see `loadConfigWithStatus` and
 * `loadCheckDefinitions`). Never throws: an unsafe state path (e.g. `.techybara`
 * replaced by a symlink) is reported as `invalid`, not allowed to propagate and
 * crash a hook.
 */
export function readConfigDocument(top: string): ConfigDocument {
  const path = join(top, ".techybara", "config.json");
  try {
    assertSafeStatePath(top, path);
  } catch (err) {
    return { kind: "invalid", reason: `refusing unsafe config path: ${String(err)}` };
  }
  if (!existsSync(path)) return { kind: "absent" };
  let size: number;
  try {
    size = statSync(path).size;
  } catch (err) {
    return { kind: "invalid", reason: `could not stat config file: ${String(err)}` };
  }
  if (size > MAX_CONFIG_FILE_BYTES) {
    return { kind: "invalid", reason: `config file exceeds ${MAX_CONFIG_FILE_BYTES} bytes` };
  }
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (err) {
    return { kind: "invalid", reason: `could not read config file: ${String(err)}` };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { kind: "invalid", reason: "config file is not valid JSON" };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { kind: "invalid", reason: "config file must be a JSON object" };
  }
  return { kind: "ok", raw: raw as Record<string, unknown> };
}

/**
 * Load config from `<top>/.techybara/config.json`, falling back to defaults for
 * a missing/corrupt file or any missing field. Never throws — a broken config
 * must not break a session. Callers that need to know *whether* it fell back to
 * defaults because the file is actually broken (as opposed to simply absent)
 * should use `loadConfigWithStatus` instead — this thin wrapper exists only so
 * pre-existing call sites that never cared don't have to change.
 */
export function loadConfig(top: string): TechyBaraConfig {
  return loadConfigWithStatus(top).config;
}

/**
 * Same as `loadConfig`, but also reports when the document existed and failed
 * to parse/validate as an object — as opposed to simply not existing. This is
 * what lets a caller (see `report/run.ts`) surface "your config is broken" as a
 * visible partial instead of silently behaving as if nothing were configured.
 */
export function loadConfigWithStatus(top: string): {
  config: TechyBaraConfig;
  invalid: string | null;
} {
  const base = defaultConfig();
  const doc = readConfigDocument(top);
  if (doc.kind !== "ok") {
    return { config: base, invalid: doc.kind === "invalid" ? doc.reason : null };
  }
  const r = doc.raw;
  return {
    config: {
      protectedPaths: stringArray(r.protectedPaths) ?? base.protectedPaths,
      ignorePaths: stringArray(r.ignorePaths) ?? base.ignorePaths,
      maxFileSizeMB: positiveNumber(r.maxFileSizeMB) ?? base.maxFileSizeMB,
      maxFiles: positiveNumber(r.maxFiles) ?? base.maxFiles,
      requiredChecks: requiredChecksArray(r.requiredChecks) ?? base.requiredChecks,
      enforce: typeof r.enforce === "boolean" ? r.enforce : base.enforce,
    },
    invalid: null,
  };
}

function stringArray(value: unknown): string[] | undefined {
  return Array.isArray(value) && value.every((v) => typeof v === "string") ? value : undefined;
}

export const VERIFICATION_CATEGORIES: readonly VerificationCategory[] = [
  "test",
  "typecheck",
  "lint",
  "build",
  "format",
  "package",
];

/**
 * Lenient by design (see the `requiredChecks` field doc above): a required id
 * doesn't have to be a known category — it may be a named-check id defined
 * elsewhere in this same file. Only the array shape is validated here (every
 * element a non-empty string); whether each id actually resolves is decided
 * later, in report/contract.ts, where both category and check definitions are
 * available together. Rejecting the whole array here — as the old
 * category-only validator did — would silently revert a config with one
 * unresolved id back to "no contract configured", exactly the class of bug
 * this replaces (see docs/roadmap.md P0-2's sibling finding).
 */
function requiredChecksArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) return undefined;
  const cleaned = value.map((v) => v.trim()).filter((v) => v.length > 0);
  return [...new Set(cleaned)];
}

/** Update only the completion contract while preserving every other config key. */
export function writeRequiredChecks(top: string, requiredChecks: VerificationCategory[]): void {
  const path = join(top, ".techybara", "config.json");
  assertSafeStatePath(top, path);
  let raw: Record<string, unknown> = {};
  if (existsSync(path)) {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`Refusing to overwrite invalid TechyBara config: ${path}`);
    }
    raw = parsed as Record<string, unknown>;
  }
  raw.requiredChecks = [...new Set(requiredChecks)];
  ensureSafeStateDirectory(top, stateDir(top));
  writeStateFileAtomic(top, path, JSON.stringify(raw, null, 2) + "\n");
}

function positiveNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

// ---------------------------------------------------------------------------
// Named checks (Verification Freshness, milestone 1).
//
// Deliberately NOT part of TechyBaraConfig/defaultConfig: nothing outside this
// feature reads named checks (the report pipeline, contract, and snapshot
// engine never touch them), so widening the config type everyone else loads on
// every hook invocation would be pure risk for no shared benefit. This is a
// self-contained, additive read path.
// ---------------------------------------------------------------------------

export interface CheckValidity {
  mode: "session";
}

export interface CheckDefinition {
  id: string;
  category: VerificationCategory;
  command: string;
  /** Normalized, repo-relative, POSIX-style; "." when unset. */
  cwd: string;
  /** Repo-relative glob patterns; normalized, deduped, sorted. */
  inputs: string[];
  /** Repo-relative glob patterns; normalized, deduped, sorted; may be empty. */
  invalidators: string[];
  validity: CheckValidity;
}

export interface CheckIssue {
  /** The check's declared id, or "<unknown>" when the entry has none. */
  id: string;
  issue: string;
}

/**
 * Directories the verification-scope walker (report/evidence.ts) never
 * descends into. Kept here too, duplicated rather than imported, so config.ts
 * (imported by evidence.ts for CheckDefinition) never cycles back to it. Keep
 * this list in sync with SCOPE_PRUNE_DIRS in report/evidence.ts.
 */
const SCOPE_EXCLUDED_DIRS = new Set([
  ".git",
  "node_modules",
  ".techybara",
  ".next",
  "dist",
  "build",
  "out",
  "coverage",
  "__pycache__",
  "venv",
  ".venv",
  "target",
  ".cache",
]);

/** True when a glob's literal (non-wildcard) path segments name an excluded directory. */
export function targetsExcludedDir(glob: string): boolean {
  return glob
    .split("/")
    .some((segment) => segment !== "**" && segment !== "*" && SCOPE_EXCLUDED_DIRS.has(segment));
}

function normalizeRepoRelativeDir(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const posix = raw.replace(/\\/g, "/").trim();
  if (posix.length === 0) return ".";
  if (posix.startsWith("/") || /^[A-Za-z]:/.test(posix)) return null;
  const parts = posix.split("/").filter((p) => p.length > 0 && p !== ".");
  if (parts.some((p) => p === "..")) return null;
  return parts.length === 0 ? "." : parts.join("/");
}

export function normalizeScopeGlob(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const posix = raw.replace(/\\/g, "/").trim();
  if (posix.length === 0) return null;
  if (posix.startsWith("/") || /^[A-Za-z]:/.test(posix)) return null;
  if (posix.split("/").some((p) => p === "..")) return null;
  return posix;
}

function parseCheckDefinition(
  raw: unknown,
  seenIds: ReadonlySet<string>,
): { ok: true; check: CheckDefinition } | { ok: false; id: string; issue: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, id: "<unknown>", issue: "check entry is not an object" };
  }
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" ? r.id.trim() : "";
  if (!id) return { ok: false, id: "<unknown>", issue: "check id is missing or empty" };
  if (seenIds.has(id)) return { ok: false, id, issue: `duplicate check id "${id}"` };
  if (
    typeof r.category !== "string" ||
    !(VERIFICATION_CATEGORIES as readonly string[]).includes(r.category)
  ) {
    return { ok: false, id, issue: `check "${id}" has an unknown or missing category` };
  }
  const command = typeof r.command === "string" ? r.command.trim() : "";
  if (!command) return { ok: false, id, issue: `check "${id}" has a missing or empty command` };
  const maskIssue = maskReason(shellCode(command));
  if (maskIssue) {
    return {
      ok: false,
      id,
      issue: `check "${id}" command shape may hide its real exit status (${maskIssue})`,
    };
  }
  const cwd = r.cwd === undefined ? "." : normalizeRepoRelativeDir(r.cwd);
  if (cwd === null) {
    return { ok: false, id, issue: `check "${id}" has an unsafe or invalid cwd` };
  }
  const inputsRaw = Array.isArray(r.inputs) ? r.inputs : null;
  if (!inputsRaw || inputsRaw.length === 0) {
    return { ok: false, id, issue: `check "${id}" must declare at least one input glob` };
  }
  const inputs: string[] = [];
  for (const g of inputsRaw) {
    const glob = normalizeScopeGlob(g);
    if (glob === null) return { ok: false, id, issue: `check "${id}" has an invalid input glob` };
    if (targetsExcludedDir(glob)) {
      return {
        ok: false,
        id,
        issue: `check "${id}" input glob "${glob}" targets a directory that is never scanned for verification evidence`,
      };
    }
    inputs.push(glob);
  }
  const invalidatorsRaw = r.invalidators === undefined ? [] : r.invalidators;
  if (!Array.isArray(invalidatorsRaw)) {
    return { ok: false, id, issue: `check "${id}" invalidators must be an array of globs` };
  }
  const invalidators: string[] = [];
  for (const g of invalidatorsRaw) {
    const glob = normalizeScopeGlob(g);
    if (glob === null) {
      return { ok: false, id, issue: `check "${id}" has an invalid invalidator glob` };
    }
    if (targetsExcludedDir(glob)) {
      return {
        ok: false,
        id,
        issue: `check "${id}" invalidator glob "${glob}" targets a directory that is never scanned for verification evidence`,
      };
    }
    invalidators.push(glob);
  }
  const validityRaw = r.validity;
  const mode =
    validityRaw && typeof validityRaw === "object"
      ? (validityRaw as Record<string, unknown>).mode
      : undefined;
  if (mode !== undefined && mode !== "session") {
    return { ok: false, id, issue: `check "${id}" has an unsupported validity mode` };
  }
  return {
    ok: true,
    check: {
      id,
      category: r.category as VerificationCategory,
      command,
      cwd,
      inputs: [...new Set(inputs)].sort(),
      invalidators: [...new Set(invalidators)].sort(),
      validity: { mode: "session" },
    },
  };
}

/**
 * Read `checks` from `.techybara/config.json`. Never throws: a missing file,
 * malformed JSON, or an entry that fails validation simply yields fewer valid
 * checks plus a diagnostic in `issues` — the same lenient contract as the rest
 * of this module, but with visibility instead of silent dropping.
 */
/**
 * Sentinel id for an issue that describes the whole config document (unreadable
 * file, malformed JSON, non-object) rather than one `checks` entry. Distinct
 * from a per-entry `"<unknown>"` id (see `parseCheckDefinition`) so a caller can
 * tell "your config is broken" apart from "one check entry is broken".
 */
export const CONFIG_DOCUMENT_ISSUE_ID = "<config>";

export function loadCheckDefinitions(top: string): {
  checks: CheckDefinition[];
  issues: CheckIssue[];
} {
  const doc = readConfigDocument(top);
  if (doc.kind === "absent") return { checks: [], issues: [] };
  if (doc.kind === "invalid") {
    return { checks: [], issues: [{ id: CONFIG_DOCUMENT_ISSUE_ID, issue: doc.reason }] };
  }
  const list = doc.raw.checks;
  if (!Array.isArray(list)) return { checks: [], issues: [] };

  const checks: CheckDefinition[] = [];
  const issues: CheckIssue[] = [];
  const seen = new Set<string>();
  for (const entry of list) {
    const parsed = parseCheckDefinition(entry, seen);
    if (parsed.ok) {
      checks.push(parsed.check);
      seen.add(parsed.check.id);
    } else {
      issues.push({ id: parsed.id, issue: parsed.issue });
    }
  }
  return { checks, issues };
}
