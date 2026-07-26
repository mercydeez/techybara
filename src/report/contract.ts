// Completion contract: are the checks the user required actually satisfied,
// given the *current* state of the repository?
//
// Two independent evidence sources feed a requirement, at different strengths
// (see docs/evidence-model.md and docs/decisions/0002-named-checks-as-contract-primitive.md):
//
//  - A CATEGORY requirement (e.g. "test") is satisfied by any v1 receipt whose
//    outcome is a trustworthy success, reset whenever the turn/session changes.
//    This has no ordering guarantee against edits made later in the same turn
//    — a success observed before an edit still satisfies the category. Weaker,
//    labeled `evidenceStrength: "observed"`.
//  - A NAMED-CHECK requirement (an id from .techybara/config.json's `checks`)
//    is satisfied iff `evaluateFreshness()` currently reports it `fresh` —
//    content-equality against the bytes on disk right now, so ordering is
//    irrelevant by construction. Stronger, labeled `evidenceStrength: "exact"`.
//    Stateless: never persisted in contract.json, always freshly derived.
//
// A required id that matches neither a category nor a configured check is
// never silently dropped: it stays permanently pending and is named in
// `unresolvedRequirements`, so a typo'd or removed check id fails loud.
import { existsSync, readFileSync, rmSync, statSync } from "node:fs";
import type { SessionDelta } from "../core/diff.js";
import {
  assertSafeStatePath,
  ensureSafeStateDirectory,
  writeStateFileAtomic,
} from "../core/fsutil.js";
import { contractStatePath, sessionDir } from "../core/paths.js";
import type { FreshnessState } from "./freshness.js";
import { summarize, type Receipt, type VerificationCategory } from "./receipt.js";

export const CONTRACT_STATE_VERSION = 1;
const MAX_CONTRACT_STATE_BYTES = 8 * 1024;
const CATEGORIES: readonly VerificationCategory[] = [
  "test",
  "typecheck",
  "lint",
  "build",
  "format",
  "package",
];

function isCategory(id: string): id is VerificationCategory {
  return (CATEGORIES as readonly string[]).includes(id);
}

export type CompletionStatus =
  | "not-configured"
  | "not-applicable"
  | "incomplete"
  | "complete";

/**
 * "exact": every requirement resolved to a named check, each proven fresh by
 * content equality — an ordering-proof contract. "observed": at least one
 * requirement is a bare category (or could not be resolved at all) — the
 * legacy, ordering-unproven contract. See docs/evidence-model.md.
 */
export type EvidenceStrength = "exact" | "observed";

export interface CompletionEvaluation {
  status: CompletionStatus;
  required: string[];
  satisfied: string[];
  pending: string[];
  /** Required categories/checks whose latest evidence included a failure. */
  failed: string[];
  /** Required categories/checks whose latest evidence could not be trusted. */
  unknown: string[];
  /** A partial file/evidence comparison can never satisfy the contract. */
  evidencePartial: boolean;
  evidenceStrength: EvidenceStrength;
  /** Required ids matching neither a known category nor a configured check. */
  unresolvedRequirements: string[];
}

interface ContractState {
  version: number;
  /** Category-only: named-check satisfaction is stateless and never persisted. */
  required: VerificationCategory[];
  pending: VerificationCategory[];
  active: boolean;
}

export interface EvaluateContractOptions {
  top: string;
  sessionId: string;
  /** Category names and/or named-check ids, as configured in requiredChecks. */
  required: readonly string[];
  /** Freshness state for every currently-valid configured named check. */
  namedCheckResults: ReadonlyMap<string, FreshnessState>;
  turn: SessionDelta;
  session: SessionDelta;
  turnReceipts: readonly Receipt[];
  persist: boolean;
}

export function evaluateContract(opts: EvaluateContractOptions): CompletionEvaluation {
  const required = [...new Set(opts.required)];
  const evidencePartial = opts.turn.degraded || opts.session.degraded;

  if (required.length === 0) {
    if (opts.persist) removeContractState(opts.top, opts.sessionId);
    return emptyEvaluation("not-configured", required, evidencePartial);
  }

  const nonNamedCheck = required.filter((id) => !opts.namedCheckResults.has(id));
  const categoryRequired = nonNamedCheck.filter(isCategory);
  const unresolvedRequirements = nonNamedCheck.filter((id) => !isCategory(id));

  const evidenceStrength: EvidenceStrength =
    categoryRequired.length === 0 && unresolvedRequirements.length === 0 ? "exact" : "observed";

  const active = opts.session.changes.length > 0 || opts.session.headChanged;
  if (!active) {
    if (opts.persist) {
      writeContractState(opts.top, opts.sessionId, {
        required: categoryRequired,
        pending: [],
        active: false,
      });
    }
    return {
      ...emptyEvaluation("not-applicable", required, evidencePartial),
      evidenceStrength,
      unresolvedRequirements,
    };
  }

  const previous = readContractState(opts.top, opts.sessionId);
  const reset = opts.turn.changes.length > 0 || opts.turn.headChanged || !previous?.active;
  const categoryPending = new Set<VerificationCategory>(
    reset
      ? categoryRequired
      : [
          ...previous.pending.filter((category) => categoryRequired.includes(category)),
          ...categoryRequired.filter((category) => !previous.required.includes(category)),
        ],
  );
  const failed: string[] = [];
  const unknown: string[] = [];

  for (const result of summarize(opts.turnReceipts)) {
    if (!categoryRequired.includes(result.category)) continue;
    if (result.outcome === "success") {
      categoryPending.delete(result.category);
    } else {
      categoryPending.add(result.category);
      if (result.outcome === "fail") failed.push(result.category);
      else unknown.push(result.category);
    }
  }

  // Named-check satisfaction is stateless: re-derived from the current
  // freshness snapshot every call, never carried forward across turns. A
  // `fresh` result is itself proof against the *current* bytes, so there is
  // nothing to "reset on edit" — an edit that touches the check's scope makes
  // it stale on its own, and one that doesn't leaves it correctly fresh.
  const namedCheckPending = new Set<string>();
  for (const id of required) {
    const state = opts.namedCheckResults.get(id);
    if (state === undefined) continue; // not a named check requirement
    if (state !== "fresh") {
      namedCheckPending.add(id);
      if (state === "failed") failed.push(id);
      else if (state === "unknown") unknown.push(id);
    }
  }

  const pendingSet = new Set<string>([
    ...categoryPending,
    ...namedCheckPending,
    ...unresolvedRequirements,
  ]);
  const orderedPending = required.filter((id) => pendingSet.has(id));

  if (opts.persist) {
    writeContractState(opts.top, opts.sessionId, {
      required: categoryRequired,
      pending: [...categoryPending],
      active: true,
    });
  }

  return {
    status: orderedPending.length === 0 && !evidencePartial ? "complete" : "incomplete",
    required,
    satisfied: required.filter((id) => !pendingSet.has(id)),
    pending: orderedPending,
    failed,
    unknown,
    evidencePartial,
    evidenceStrength,
    unresolvedRequirements,
  };
}

function emptyEvaluation(
  status: CompletionStatus,
  required: string[],
  evidencePartial: boolean,
): CompletionEvaluation {
  return {
    status,
    required,
    satisfied: [],
    pending: [],
    failed: [],
    unknown: [],
    evidencePartial,
    evidenceStrength: "observed",
    unresolvedRequirements: [],
  };
}

function writeContractState(
  top: string,
  sessionId: string,
  state: Omit<ContractState, "version">,
): void {
  ensureSafeStateDirectory(top, sessionDir(top, sessionId));
  writeStateFileAtomic(
    top,
    contractStatePath(top, sessionId),
    JSON.stringify({ version: CONTRACT_STATE_VERSION, ...state } satisfies ContractState) + "\n",
    MAX_CONTRACT_STATE_BYTES,
  );
}

function readContractState(top: string, sessionId: string): ContractState | null {
  const path = contractStatePath(top, sessionId);
  try {
    assertSafeStatePath(top, path);
    if (!existsSync(path) || statSync(path).size > MAX_CONTRACT_STATE_BYTES) return null;
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<ContractState>;
    if (
      parsed.version !== CONTRACT_STATE_VERSION ||
      typeof parsed.active !== "boolean" ||
      !validCategories(parsed.required) ||
      !validCategories(parsed.pending)
    ) {
      return null;
    }
    return parsed as ContractState;
  } catch {
    return null;
  }
}

function validCategories(value: unknown): value is VerificationCategory[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        typeof item === "string" &&
        (CATEGORIES as readonly string[]).includes(item),
    )
  );
}

function removeContractState(top: string, sessionId: string): void {
  const path = contractStatePath(top, sessionId);
  try {
    assertSafeStatePath(top, path);
    rmSync(path, { force: true });
  } catch {
    // A stale disabled-contract state is ignored because requiredChecks is empty.
  }
}
