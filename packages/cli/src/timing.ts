import type { GuardRenewal, RuleCost, RunTiming } from "@stateward/core/internal";
import type { EarlierRuns } from "./heap.js";

/**
 * `check --timing`: where the check spent its time, for the developers of stateward and of rule
 * packs (docs/user/ci.md, "Why is it slow?"). Printed after the summary.
 */

const ms = (value: number): string => `${Math.round(value).toLocaleString("en-US")} ms`;

const share = (part: number, whole: number): string =>
  whole <= 0 ? "" : `${((100 * part) / whole).toFixed(1)}%`;

const megabytes = (bytes: number): string => `${(bytes / 1_048_576).toFixed(1)} MB`;

const wholeMegabytes = (bytes: number): string =>
  `${Math.round(bytes / 1_048_576).toLocaleString("en-US")} MB`;

/** One phase line: the name padded, the time and the share right-aligned. */
function phaseLine(name: string, value: number, total: number, note = ""): string {
  return `  ${name.padEnd(22)}${ms(value).padStart(11)}${share(value, total).padStart(8)}${note === "" ? "" : `  ${note}`}`;
}

/** A rule's own work: its time outside type questions. */
const ownMs = (cost: RuleCost): number => cost.ms - cost.typeMs;

function ruleLine(cost: RuleCost, total: number): string {
  // A project rule's file side is where it asks type questions, so they come off it.
  const split =
    cost.kind === "project"
      ? ` (summarize ${ms(cost.fileMs - cost.typeMs)}, check ${ms(cost.projectMs)})`
      : "";
  const reused = cost.reused > 0 ? `, ${String(cost.reused)} from the cache` : "";
  return [
    ms(ownMs(cost)).padStart(11),
    share(ownMs(cost), total).padStart(7),
    ms(cost.typeMs).padStart(11),
    `  ${cost.ruleId}${split}; ${String(cost.files)} files${reused}`,
  ].join("");
}

/** The processes before this one that ran out of memory, and the time of all. */
function earlierLines(earlier: EarlierRuns, total: number): string[] {
  if (earlier.count === 0) return [];
  const processes =
    earlier.count === 1
      ? "1 earlier process ran"
      : `${String(earlier.count)} earlier processes ran`;
  return [
    `  ${processes} out of memory (${ms(earlier.ms)}); all ${String(earlier.count + 1)} processes took ${ms(earlier.ms + total)}`,
  ];
}

/** How many type checkers each project used (a project whose files all came from the cache used none). */
function checkerLines(run: RunTiming, show: (tsconfig: string) => string): string[] {
  const used = run.checkers.filter((project) => project.count > 0);
  if (used.length === 0) return [];
  const each = used
    .map((project) => `${show(project.tsconfig)} ${String(project.count)}`)
    .join(", ");
  return [`  type checkers used by each project: ${each}`];
}

/**
 * The timing report: the phases of the check (shares of its whole time), then every rule that ran,
 * the slowest first. `fixTrialsMs`: the time `--format json` spent trying fixes after the check;
 * `peakBytes`: the most memory the process held (its peak resident set).
 */
export function formatTiming(
  run: RunTiming,
  fixTrialsMs: number | undefined,
  peakBytes: number,
  context: {
    /** The processes before this one that ran out of memory (heap.ts). */
    earlier: EarlierRuns;
    /** A project's tsconfig as the developer knows it (relative to their folder). */
    show: (tsconfig: string) => string;
  },
): string {
  const total = run.totalMs;
  const ruleMs = run.rules.reduce((sum, cost) => sum + ownMs(cost), 0);
  const rules = [...run.rules].sort(
    (a, b) => ownMs(b) - ownMs(a) || (a.ruleId < b.ruleId ? -1 : a.ruleId > b.ruleId ? 1 : 0),
  );
  const live =
    run.liveHeapBytes === undefined
      ? ""
      : `; live heap after the files ${megabytes(run.liveHeapBytes)}`;
  const lines = [
    "",
    `Timing (the check took ${ms(total)}; peak memory ${megabytes(peakBytes)}${live}):`,
    ...earlierLines(context.earlier, total),
    ...checkerLines(run, context.show),
    phaseLine("building programs", run.programMs, total, "parsing and binding"),
    phaseLine(
      "type questions",
      run.typeMs,
      total,
      "the type checking the rules ask for, shared by every rule",
    ),
    phaseLine("rules", ruleMs, total, "their own work"),
    phaseLine("fingerprints", run.fingerprintMs, total, "for the results cache"),
    phaseLine("stated values", run.ledgerMs, total, "finding every use of each stated value"),
    phaseLine("other", run.otherMs, total, "syntax, imports, ignores, sorting"),
    ...(fixTrialsMs === undefined
      ? []
      : [`  ${"trying fixes".padEnd(22)}${ms(fixTrialsMs).padStart(11)}  after the check`]),
    "",
    "peak memory: the most the process held, which follows its heap limit. live heap: what was",
    "still in use after a full garbage collection once every file was checked.",
    "Rules by their own time, outside type questions. share: of the whole check's time. type: the",
    "rule's time in type questions; the first rule to ask a question pays for the type checking it",
    "needs, so a rule's type time includes work the rules after it reuse. Turning a rule off saves its own time, and part of its type",
    "time when no other rule asks the same questions.",
    `${"time".padStart(11)}${"share".padStart(7)}${"type".padStart(11)}  rule`,
    ...rules.map((cost) => ruleLine(cost, total)),
  ];
  return `${lines.join("\n")}\n`;
}

/** `check --verbose`: the line for each time the heap makes a project start a new type checker. */
export function renewalLine(renewal: GuardRenewal, show: (tsconfig: string) => string): string {
  return `stateward: info: new type checker for ${show(renewal.tsconfig)} after ${renewal.files.toLocaleString("en-US")} files: heap ${wholeMegabytes(renewal.usedBytes)} of ${wholeMegabytes(renewal.limitBytes)}\n`;
}
