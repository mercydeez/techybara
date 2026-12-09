// Rendering: turn a turn delta + session delta + verification receipts into
// (a) a compact summary for the Stop hook's systemMessage, and (b) a full
// markdown report written to disk.
import { isTestPath, type FileCategory } from "../core/category.js";
import type { SessionDelta } from "../core/diff.js";
import type { Receipt, UnknownReason, VerificationOutcome } from "./receipt.js";
import type { CompletionEvaluation } from "./contract.js";
import type { FreshnessResult } from "./freshness.js";
import { summarize } from "./receipt.js";

/**
 * Look up a pending requirement's named-check freshness detail, if it has
 * one (bare categories have no equivalent — their only detail is the id
 * itself). This is what lets the flagship line — "backend:test is stale
 * because src/auth/session.ts changed" — actually appear where the agent and
 * the user read every turn, instead of only behind a manual `techybara next`.
 */
function pendingDetail(id: string, byId: ReadonlyMap<string, FreshnessResult>): string {
  const fr = byId.get(id);
  if (!fr) return id;
  if (fr.state === "stale" && fr.invalidatedBy && fr.invalidatedBy.length > 0) {
    const first = fr.invalidatedBy[0]!;
    const more = fr.invalidatedBy.length - 1;
    return `${id} (stale — ${first.path} ${first.kind}${more > 0 ? `, +${more} more` : ""})`;
  }
  if (fr.reason) return `${id} (${fr.state} — ${fr.reason})`;
  return `${id} (${fr.state})`;
}

const OUTCOME_MARK: Record<VerificationOutcome, string> = {
  success: "✓",
  fail: "✗",
  unknown: "?",
};

const UNKNOWN_REASON_SHORT: Record<UnknownReason, string> = {
  "piped-exit-status": "piped exit status",
  "masked-exit-status": "exit status may be masked",
  interrupted: "interrupted before completion",
  "unconfirmed-shell": "shell source unconfirmed",
};

/** e.g. "✓ test · ? typecheck (piped exit status)". */
function receiptsFragment(receipts: readonly Receipt[]): string {
  return summarize(receipts)
    .map((s) => {
      const reason =
        s.outcome === "unknown"
          ? ` (${s.reason ? UNKNOWN_REASON_SHORT[s.reason] : "reason unavailable"})`
          : "";
      return `${OUTCOME_MARK[s.outcome]} ${s.category}${reason}`;
    })
    .join(" · ");
}

export interface ChangedTestFiles {
  modified: string[];
  deleted: string[];
}

/**
 * Existing test files modified or deleted this session, reported only when a
 * test also passed this session — a green suite proves the bar that exists
 * now, and agents are known to move the bar. Added tests are not flagged.
 * Paths only; contents are never read.
 */
export function changedTestFiles(
  session: SessionDelta,
  sessionReceipts: readonly Receipt[] = [],
  namedCheckResults: readonly FreshnessResult[] = [],
): ChangedTestFiles | null {
  const passed =
    sessionReceipts.some((r) => r.category === "test" && r.outcome === "success") ||
    namedCheckResults.some((r) => r.category === "test" && (r.state === "fresh" || r.state === "stale"));
  if (!passed) return null;
  const changed = session.changes.filter((c) => c.kind !== "added" && isTestPath(c.path));
  if (changed.length === 0) return null;
  return {
    modified: changed.filter((c) => c.kind === "modified").map((c) => c.path),
    deleted: changed.filter((c) => c.kind === "deleted").map((c) => c.path),
  };
}

const MAX_INLINE_ITEMS = 3;

/** Keep the Stop message readable regardless of list length — sensitive
 * paths, pending checks, and unresolved requirement ids all use this. */
function capList(items: readonly string[]): string {
  const shown = items.slice(0, MAX_INLINE_ITEMS);
  const remaining = items.length - shown.length;
  return `${shown.join(", ")}${remaining > 0 ? ` (+${remaining} more)` : ""}`;
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Spell out what changed, rather than leaving the reader to decode symbols.
 * `~6` gave no clue whether it counted files, edits, hunks, or lines; every
 * count here is **distinct files**, never edits or lines.
 *
 * One kind of change reads naturally ("1 file modified"). A mix needs the total
 * up front, because that is the number the session count is comparable to.
 */
function describeChanges(d: SessionDelta): string {
  const total = d.changes.length;
  if (total === 0) return "no files changed";
  const kinds: readonly (readonly [number, string])[] = [
    [d.added, "added"],
    [d.modified, "modified"],
    [d.deleted, "deleted"],
  ];
  const present = kinds.filter(([n]) => n > 0);
  const only = present[0];
  if (present.length === 1 && only) return `${plural(only[0], "file")} ${only[1]}`;
  return `${plural(total, "file")} changed (${present.map(([n, l]) => `${n} ${l}`).join(", ")})`;
}

/** Compact, actionable summary for the in-session Stop message. */
export function renderOneLine(
  turn: SessionDelta,
  session: SessionDelta,
  turnReceipts: readonly Receipt[] = [],
  completion?: CompletionEvaluation,
  namedCheckResults: readonly FreshnessResult[] = [],
  sessionReceipts: readonly Receipt[] = [],
): string | null {
  const namedCheckById = new Map(namedCheckResults.map((r) => [r.checkId, r]));
  const partial = turn.degraded || session.degraded;
  const hasUnverifiedReceipt = turnReceipts.some((receipt) => receipt.outcome !== "success");
  const hasReportableEvidence =
    turn.changes.length > 0 ||
    session.changes.length > 0 ||
    partial ||
    session.headChanged ||
    hasUnverifiedReceipt;
  if (!hasReportableEvidence) return null;

  // Severity-first: a live secret-path change is the one fact a reader must
  // never scroll past, so it leads every other segment.
  const segments: string[] = [];
  if (turn.protectedPaths.length > 0) {
    segments.push(`⚠️ Sensitive paths changed this turn: ${capList(turn.protectedPaths)}`);
  }
  const tests = changedTestFiles(session, sessionReceipts, namedCheckResults);
  if (tests) {
    const counts = [
      tests.modified.length > 0 ? `${tests.modified.length} modified` : "",
      tests.deleted.length > 0 ? `${tests.deleted.length} deleted` : "",
    ].filter(Boolean);
    segments.push(`⚠️ Tests passed, but existing test files changed (${counts.join(", ")})`);
  }

  // "Turn" = files differing from the end of the previous turn.
  // "Session" = the end-state diff from the session baseline — a distinct,
  // cumulative fact even when it numerically matches Turn (e.g. turn 1),
  // so it's always shown rather than guessed to be redundant.
  segments.push(`Turn: ${describeChanges(turn)}`);
  segments.push(
    session.changes.length === 0
      ? `Session: no files differ from baseline`
      : `Session: ${plural(session.changes.length, "file")} ${
          session.changes.length === 1 ? "differs" : "differ"
        } from baseline`,
  );

  if (completion?.status === "complete") {
    segments.push(
      completion.evidenceStrength === "exact"
        ? `Contract: ✓ complete (${capList(completion.required)})`
        : `Contract: ? observed (${capList(completion.required)}) — ordering vs this turn's edits unproven`,
    );
  } else if (completion?.status === "incomplete") {
    const reason = completion.evidencePartial
      ? "evidence is partial"
      : `missing: ${capList(completion.pending.map((id) => pendingDetail(id, namedCheckById)))}`;
    segments.push(`Contract: ✗ incomplete — ${reason}`);
  }

  const verification = receiptsFragment(turnReceipts);
  if (verification) {
    segments.push(`Verification: ${verification}`);
  } else if (turn.changes.length > 0) {
    segments.push(`Verification: not observed`);
  }

  if (session.headChanged) segments.push(`⚠️ history moved`);

  // A degraded delta is a partial verification; say so once, up front, rather
  // than restating it again at the end of the same line.
  const line = partial
    ? `🦫 ⚠️ Partial report — ${segments.join(" · ")}`
    : `🦫 ${segments.join(" · ")}`;

  const next = nextAction(turn, session, turnReceipts, completion, partial, tests);
  return next ? `${line}\n↳ Next: ${next} · Details: \`techybara report\`` : line;
}

/** Exactly one next action, highest-priority first — a semicolon-joined list
 * of five different fixes is not actionable, it's a todo dump. */
function nextAction(
  turn: SessionDelta,
  session: SessionDelta,
  turnReceipts: readonly Receipt[],
  completion: CompletionEvaluation | undefined,
  partial: boolean,
  tests: ChangedTestFiles | null = null,
): string | null {
  if (partial) return "review the partial-report notes";
  if (completion?.unresolvedRequirements && completion.unresolvedRequirements.length > 0) {
    return `fix unresolved required check id(s) — matches neither a category nor a configured check: ${capList(completion.unresolvedRequirements)}`;
  }
  const outcomes = summarize(turnReceipts);
  if (outcomes.some((s) => s.outcome === "fail")) return "review failed checks";
  if (outcomes.some((s) => s.outcome === "unknown")) {
    return "re-run unknown checks as standalone commands";
  }
  // A live secret-path change outranks a routine "you haven't run typecheck
  // yet" reminder — it must never be silently dropped from the one Next slot.
  if (turn.protectedPaths.length > 0) {
    return "review sensitive-path changes (contents are not retained or shown)";
  }
  if (tests) {
    return `check the bar wasn't lowered in ${capList([...tests.deleted, ...tests.modified])}`;
  }
  if (completion?.status === "incomplete" && completion.pending.length > 0) {
    return `run required checks: ${capList(completion.pending)}`;
  }
  if (session.headChanged) return "review Git history movement";
  if (completion?.status === "complete" && completion.evidenceStrength === "observed") {
    return "define named checks for a provable contract";
  }
  return null;
}

/**
 * A short Markdown block for a pull-request description: what the reviewer
 * who did not watch the session needs, and nothing session-internal.
 */
export function renderPrReceipt(
  session: SessionDelta,
  completion: CompletionEvaluation | undefined,
  namedCheckResults: readonly FreshnessResult[] = [],
  sessionReceipts: readonly Receipt[] = [],
): string {
  const code = (paths: readonly string[], max = 10): string => {
    const shown = paths.slice(0, max).map((p) => `\`${p}\``);
    return `${shown.join(", ")}${paths.length > max ? ` (+${paths.length - max} more)` : ""}`;
  };
  const byCategory = CATEGORY_ORDER.map(
    (c) => [CATEGORY_LABEL[c], session.changes.filter((x) => x.category === c).length] as const,
  ).filter(([, n]) => n > 0);

  const lines = ["### 🦫 TechyBara receipt", ""];
  lines.push(
    session.changes.length === 0
      ? "- **Files:** none differ from the session start"
      : `- **Files:** ${describeChanges(session)} — ${byCategory.map(([l, n]) => `${l} ${n}`).join(", ")}`,
  );

  const byId = new Map(namedCheckResults.map((r) => [r.checkId, r]));
  const required =
    completion && completion.required.length > 0
      ? completion.required.map((id) =>
          completion.satisfied.includes(id) ? `✓ ${id}` : `✗ ${pendingDetail(id, byId)}`,
        )
      : [];
  const observed = summarize(sessionReceipts).map((s) => `${OUTCOME_MARK[s.outcome]} ${s.category}`);
  lines.push(
    `- **Required checks:** ${required.length > 0 ? required.join(" · ") : "none configured"}` +
      (observed.length > 0 ? ` · observed runs: ${observed.join(", ")}` : ""),
  );

  if (session.protectedPaths.length > 0) {
    lines.push(`- **⚠️ Sensitive paths changed** (contents not shown): ${code(session.protectedPaths)}`);
  }
  const tests = changedTestFiles(session, sessionReceipts, namedCheckResults);
  if (tests) {
    lines.push(
      `- **⚠️ Existing test files changed while tests passed:** ${code([...tests.deleted, ...tests.modified])}`,
    );
  }
  if (session.headChanged) lines.push("- **⚠️ Git history moved** during the session");
  if (session.degraded) lines.push(`- **⚠️ Partial evidence:** ${session.notes.join(" ")}`);
  lines.push(
    "",
    "<sub>Observed from git and Claude Code tool events by [TechyBara](https://github.com/mercydeez/techybara). " +
      "A ✓ means a check passed against the current files, not that the change is correct.</sub>",
  );
  return lines.join("\n") + "\n";
}

/** Quote a check id only when it isn't a plain shell word. */
function shellArg(id: string): string {
  return /^[\w.:/@-]+$/.test(id) ? id : JSON.stringify(id);
}

/**
 * The Stop hook's instruction *to Claude* when the contract is unmet, or null
 * when there is nothing Claude can usefully do. Only for turns that changed
 * something: a question-only turn is never sent back for older pending work.
 * Unresolved ids and partial evidence are excluded — those are config or
 * environment problems for the human, and re-running a command can't fix them.
 * Names check ids and paths only; never command output (see docs/privacy.md).
 */
export function renderBlockReason(
  turn: SessionDelta | undefined,
  completion: CompletionEvaluation | undefined,
  namedCheckResults: readonly FreshnessResult[] = [],
  cli = "npx techybara",
): string | null {
  if (!turn || completion?.status !== "incomplete" || completion.evidencePartial) return null;
  if (turn.changes.length === 0 && !turn.headChanged) return null;
  const actionable = completion.pending.filter(
    (id) => !completion.unresolvedRequirements.includes(id),
  );
  if (actionable.length === 0) return null;

  const byId = new Map(namedCheckResults.map((r) => [r.checkId, r]));
  const steps = actionable.map((id) => {
    if (byId.has(id)) return `- ${pendingDetail(id, byId)}: run \`${cli} run ${shellArg(id)}\``;
    const why = completion.failed.includes(id)
      ? "its last run failed"
      : completion.unknown.includes(id)
        ? "its exit status could not be trusted (piped, masked or interrupted)"
        : "no run was observed after your last change";
    return (
      `- ${id}: ${why}. Re-run your ${id} command on its own — no pipes, \`;\`, \`||\` or \`&\`. ` +
      "If the output is long, redirect it (`> file 2>&1`) instead of piping it."
    );
  });
  return [
    "TechyBara: you changed files, but these required checks have not passed since that change:",
    ...steps,
    "Run them, fix whatever fails, then finish. Do not weaken, skip or delete tests to get a pass.",
  ].join("\n");
}

const KIND_LABEL: Record<string, string> = {
  added: "Added",
  modified: "Modified",
  deleted: "Deleted",
};

// Ordered loudest-first: what a reviewer should look at before anything else.
const CATEGORY_ORDER: readonly FileCategory[] = [
  "dependency",
  "ci",
  "migration",
  "auth",
  "config",
  "source",
  "test",
];

const CATEGORY_LABEL: Record<FileCategory, string> = {
  dependency: "Dependency definitions",
  ci: "CI/CD workflows",
  migration: "Migrations / schema",
  auth: "Authentication / authorization",
  config: "Project configuration",
  source: "Source",
  test: "Tests",
};

// Factual, not reassuring. TechyBara never labels a change "safe".
const CATEGORY_NOTE: Partial<Record<FileCategory, string>> = {
  dependency: "Dependency definition changed — review recommended.",
  ci: "CI/CD workflow changed — review recommended.",
  migration: "Migration changed — review recommended.",
  auth: "Authentication/authorization path changed — review recommended.",
};

export interface ReportMeta {
  sessionId: string;
  generatedAt: string;
  baselineAt: string;
  turnNumber: number;
  turnReceipts: readonly Receipt[];
  sessionReceipts: readonly Receipt[];
  completion?: CompletionEvaluation;
  /** Freshness of every currently-configured named check, not just required ones. */
  namedCheckResults?: readonly FreshnessResult[];
}

export function renderMarkdown(
  turn: SessionDelta,
  session: SessionDelta,
  meta: ReportMeta,
): string {
  const lines: string[] = [];
  lines.push(`# 🦫 TechyBara evidence receipt`);
  lines.push("");
  lines.push(`- Session: \`${meta.sessionId}\``);
  lines.push(`- Turn: ${meta.turnNumber}`);
  lines.push(`- Baseline captured: ${meta.baselineAt}`);
  lines.push(`- Report generated: ${meta.generatedAt}`);
  lines.push("");

  const one = renderOneLine(
    turn,
    session,
    meta.turnReceipts,
    meta.completion,
    meta.namedCheckResults ?? [],
    meta.sessionReceipts,
  );
  if (one) {
    const [summary = "", ...details] = one.split("\n");
    lines.push(`**${summary}**`);
    lines.push(...details);
    lines.push("");
  }

  if (session.changes.length === 0 && turn.changes.length === 0) {
    lines.push(`No files currently differ from the session baseline.`);
    lines.push("");
    pushVerification(lines, turn, session, meta);
    pushNotes(lines, session);
    lines.push(limitsFooter());
    return lines.join("\n") + "\n";
  }

  lines.push(`## This turn`);
  lines.push("");
  if (turn.changes.length === 0) {
    lines.push(`No files changed in the latest turn.`);
  } else {
    lines.push(summaryLine(turn));
    lines.push("");
    for (const c of turn.changes) {
      lines.push(`- \`${c.path}\` — ${KIND_LABEL[c.kind]?.toLowerCase()}${c.protected ? " ⚠️" : ""}`);
    }
  }
  lines.push("");

  if (session.changes.length === 0) {
    lines.push(`## Session end state`);
    lines.push("");
    lines.push(`No files currently differ from the session baseline.`);
    lines.push("");
    pushVerification(lines, turn, session, meta);
    pushNotes(lines, session);
    lines.push(limitsFooter());
    return lines.join("\n") + "\n";
  }

  // Present in the session but not in this turn: changed earlier and left alone
  // since. Worth separating — a reviewer reading a turn report should still
  // know what else this session touched.
  const turnPaths = new Set(turn.changes.map((c) => c.path));
  const earlier = session.changes.filter((c) => !turnPaths.has(c.path));
  if (earlier.length > 0) {
    lines.push(`## Changed earlier this session (unchanged in the latest turn)`);
    lines.push("");
    for (const c of earlier) {
      lines.push(`- \`${c.path}\` — ${KIND_LABEL[c.kind]?.toLowerCase()}${c.protected ? " ⚠️" : ""}`);
    }
    lines.push("");
  }

  if (session.protectedPaths.length > 0) {
    lines.push(`## ⚠️ Sensitive paths changed (contents kept private)`);
    lines.push("");
    for (const p of session.protectedPaths) {
      lines.push(`- \`${p}\``);
    }
    lines.push("");
    lines.push(`> These paths match your configured protected-path patterns and **differ`);
    lines.push(`> from the session baseline**. This is a review cue, not evidence of a`);
    lines.push(`> secret leak or security breach. TechyBara hashes file bytes to detect changes`);
    lines.push(`> but never retains or displays their contents.`);
    lines.push("");
  }

  lines.push(`## Session changes by category`);
  lines.push("");
  for (const category of CATEGORY_ORDER) {
    const group = session.changes.filter((c) => c.category === category);
    if (group.length === 0) continue;
    lines.push(`### ${CATEGORY_LABEL[category]} (${group.length})`);
    lines.push("");
    const note = CATEGORY_NOTE[category];
    if (note) {
      lines.push(`> ${note}`);
      lines.push("");
    }
    for (const c of group) {
      lines.push(`- \`${c.path}\` — ${KIND_LABEL[c.kind]?.toLowerCase()}${c.protected ? " ⚠️" : ""}`);
    }
    lines.push("");
  }

  pushVerification(lines, turn, session, meta);
  pushNotes(lines, session);
  lines.push(limitsFooter());
  return lines.join("\n") + "\n";
}

function summaryLine(delta: SessionDelta): string {
  const bits: string[] = [];
  if (delta.added) bits.push(`${delta.added} added`);
  if (delta.modified) bits.push(`${delta.modified} modified`);
  if (delta.deleted) bits.push(`${delta.deleted} deleted`);
  return bits.length > 0 ? `${bits.join(", ")}.` : "No changes.";
}

function pushNotes(lines: string[], session: SessionDelta): void {
  if (session.notes.length === 0) return;
  lines.push(`## Notes`);
  lines.push("");
  for (const note of session.notes) lines.push(`- ${note}`);
  lines.push("");
}

const OUTCOME_TEXT: Record<VerificationOutcome, string> = {
  success: "reported success by the tool result",
  fail: "reported failure by the tool result",
  unknown: "ran, but its exit status could not be trusted",
};

// The compact line can only afford "? typecheck". Here there is room to say
// which kind of unknown it is — the reasons call for different responses:
// re-run without the pipe, versus the command never finished at all.
const REASON_TEXT: Record<UnknownReason, string> = {
  "piped-exit-status":
    "the command was piped, so the exit status belongs to the last stage of the pipeline, not to the command itself",
  "masked-exit-status":
    "a shell construct (`||`, `;`, `&`, `$(…)`, `if`) can hide a failure behind a zero exit status",
  interrupted: "the command was interrupted before it finished, so it reached no verdict",
  "unconfirmed-shell":
    "the command could not be confirmed as coming from the Bash tool, and the shell rules used here are POSIX-specific",
};

function pushCompletion(
  lines: string[],
  completion: CompletionEvaluation | undefined,
  namedCheckResults: readonly FreshnessResult[],
): void {
  if (!completion || completion.status === "not-configured") return;
  const byId = new Map(namedCheckResults.map((r) => [r.checkId, r]));
  lines.push(`## Completion contract`);
  lines.push("");
  if (completion.status === "not-applicable") {
    lines.push(`Not applicable: no files currently differ from the session baseline.`);
  } else if (completion.status === "complete") {
    const strengthNote =
      completion.evidenceStrength === "exact"
        ? " (named-check evidence: proven by content equality, ordering-proof.)"
        : " (category evidence only — a success observed anywhere in the turn satisfies this, even before a later edit; see docs/evidence-model.md.)";
    lines.push(`✅ Complete — trustworthy success observed for: ${completion.required.join(", ")}.${strengthNote}`);
  } else {
    const pending = completion.pending.length > 0
      ? `Pending: ${completion.pending.map((id) => `\`${pendingDetail(id, byId)}\``).join(", ")}.`
      : `All configured checks ran, but the underlying evidence is partial.`;
    lines.push(`❌ Incomplete — ${pending}`);
    if (completion.satisfied.length > 0) {
      lines.push(`Satisfied since the latest change: ${completion.satisfied.join(", ")}.`);
    }
    if (completion.unresolvedRequirements.length > 0) {
      lines.push(
        `⚠️ Unresolved required id(s), matching neither a category nor a configured check — these can never be satisfied until fixed: ${completion.unresolvedRequirements.join(", ")}.`,
      );
    }
    lines.push("");
    lines.push(`> A category requirement resets on any new file or history change. Only a`);
    lines.push(`> standalone, trustworthy success clears one; failures, interrupted calls and`);
    lines.push(`> masked exits do not. A named-check requirement is stateless: it clears the`);
    lines.push(`> moment its scope is proven unchanged since its last trustworthy pass, and`);
    lines.push(`> re-opens the moment a scoped file changes — see \`techybara next\`.`);
  }
  lines.push("");
}

function pushVerification(
  lines: string[],
  turn: SessionDelta,
  session: SessionDelta,
  meta: ReportMeta,
): void {
  pushCompletion(lines, meta.completion, meta.namedCheckResults ?? []);
  lines.push(`## Verification evidence`);
  lines.push("");

  const summary = summarize(meta.turnReceipts);
  if (summary.length === 0) {
    // Neutral, not an accusation. Not running tests is often perfectly correct.
    lines.push(`Verification not observed for this turn.`);
    lines.push("");
    if (turn.changes.length > 0) {
      lines.push(
        `> Files changed in this turn and no verification command was observed. ` +
          `That is a statement about what TechyBara saw, not a claim that the change is wrong.`,
      );
      lines.push("");
    }
  } else {
    for (const s of summary) {
      const why = s.reason ? ` — ${REASON_TEXT[s.reason]}` : "";
      lines.push(`- **${s.category}** — ${OUTCOME_TEXT[s.outcome]}${why}`);
    }
    lines.push("");
    if (summary.some((s) => s.outcome === "unknown")) {
      lines.push(
        `> \`unknown\` means TechyBara saw the command run but cannot vouch for the ` +
          `result. It is not a failure, and it is not a pass — it is the absence of ` +
          `trustworthy evidence. Re-running the command on its own usually turns it ` +
          `into a definite \`✓\` or \`✗\`.`,
      );
      lines.push("");
    }
  }

  const sessionSummary = summarize(meta.sessionReceipts);
  if (sessionSummary.length > 0) {
    lines.push(
      `Across the whole session: ` +
        sessionSummary.map((s) => `${s.category} ${OUTCOME_MARK[s.outcome]}`).join(", ") +
        ".",
    );
    lines.push("");
  }

  const tests = changedTestFiles(session, meta.sessionReceipts, meta.namedCheckResults ?? []);
  if (tests) {
    const listed = [
      ...tests.deleted.map((p) => `\`${p}\` (deleted)`),
      ...tests.modified.map((p) => `\`${p}\` (modified)`),
    ];
    lines.push(
      `> ⚠️ Tests passed this session, and these existing test files changed: ${listed.join(", ")}. ` +
        `A passing suite only proves the bar that exists now — check it wasn't lowered.`,
    );
    lines.push("");
  }

  if (session.degraded) {
    lines.push(`> ⚠️ This comparison was partial — see Notes. Silence would have been misleading.`);
    lines.push("");
  }
}

function limitsFooter(): string {
  return [
    `---`,
    ``,
    `_**What this report is.** TechyBara compares the working tree against the`,
    `session baseline and the previous turn, and records which verification`,
    `commands the Claude Code harness reported as succeeding or failing._`,
    ``,
    `_**What it still cannot prove.** It cannot tell you *who* made a change —`,
    `your own edits, your IDE, and other processes are all included. It cannot see`,
    `changes made and reverted within a single turn. A \`success\` receipt means the`,
    `tool call exited cleanly, not that the tests were meaningful or complete. It`,
    `never retains or displays file contents, command output, or`,
    `environment values._`,
  ].join("\n");
}
