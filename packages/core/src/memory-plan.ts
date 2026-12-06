import type { ProgramSize } from "./backend/program-size.js";
import { HEAP_GUARD } from "./checker-strategy.js";

/**
 * How much memory a check needs, estimated from its input before anything is built (the text of
 * each program and of its own files), never from the live heap: the same input gives the same
 * plan on every machine and run (SW5).
 *
 * The estimate, in MB, while a project is checked:
 *
 *   BASE
 *   + PARSED_BASE + PARSED_BYTES_PER_CODE_CHAR × its program's code (its text without comments
 *     and white space) + PARSED_BYTES_PER_FILE × its files   (syntax trees, binder; not sliced)
 *   + RESULT_BYTES_PER_OWN_CHAR × every project's own text   (findings and summaries kept to the end)
 *   + CHECKER_BASE + the least of
 *       CHECKER_BYTES_PER_OWN_CHAR × the own text one type checker checks (a small slice), and
 *       WIDE_CHECKER_MB + WIDE_CHECKER_BYTES_PER_OWN_CHAR × that text (a large one)
 *
 * plus, when the programs are kept (fixes are tried), the other projects' programs and checkers.
 * It must stay within USABLE_SHARE of the budget: V8 collects at length, then fails, when the live
 * heap nears its limit.
 *
 * Measured on 2026-12-02 (all eight packs, `recommended`, results cache on), the live heap read
 * after a forced collection every 1 to 3 s by a rule that samples it, with a new checker every
 * 139 to 555 files (the smaller app) and every 676 to 10,822 files (the larger):
 *
 * - a React app of 21,016 files, 95.2 M characters (the walk counts 96.9 M), 10,822 own files of
 *   35.4 M: 2,303 MB once parsed and bound (23.3 bytes a character over the 47 MB at start);
 *   about 407 MB of results after 10,141 files (12.1 bytes an own character); one checker for
 *   all files 1,060 MB (30 bytes an own character); slices of 676 files 200 to 490 MB, the
 *   densest near 110 bytes an own character;
 * - a React app of 1,549 files, 18.9 M characters, 555 own files of 6.6 M: 466 MB parsed and bound
 *   (22.2 bytes a character); 68 MB of results after 438 files (13 bytes an own character); one
 *   checker 268 MB (40 bytes), slices of 139 files about 130 MB (79 bytes).
 *
 * Parsing and binding, measured on 2026-12-03 apart from the check (a program built as stateward
 * builds it, its checker created, the heap read after a forced collection), on seven projects:
 * the two apps above (2,216 and 406 MB), a server of 25,785 files whose 295 M characters are
 * mostly the documentation comments of a library's declaration files (105 M of code: 3,620 MB),
 * two libraries of 4,226 and 2,889 files (604 and 269 MB), 40,000 own files of two lines each
 * (359 MB) and a small example (126 MB). 35 bytes a character of code, 3.5 KB a file and 100 MB
 * fit all seven within 12% but the smallest (37% over); per character of text they range from
 * 6.5 to 70 bytes. On the server, a budget of 5,120 MB in 9 slices was measured at 4,794 MB of
 * live heap; this estimate puts that plan at 5,133.
 *
 * The checker's cost per character varies fourfold between slices of one project, so the
 * constant is near the densest measured; the others are rounded up. One checker for all files
 * costs less per character (they share their types): 30 bytes for all 10,822 files, 40 for all
 * 555. So a second line bounds it, above both: 400 MB + 40 bytes an own character (1,816 MB
 * against the 1,060 measured; 652 against 268). A slice keeps the first line (`checkerMb`).
 */
export const MEMORY_MODEL = {
  /** Node, TypeScript and stateward's code, before any project (MB). */
  baseMb: 50,
  /** Syntax trees, binder, module resolution: what any program costs (MB). */
  parsedBaseMb: 100,
  /** The same, per character of the program's code (its text without comments and white space). */
  parsedBytesPerCodeChar: 35,
  /** The same, per file of the program. */
  parsedBytesPerFile: 3584,
  /** What the run keeps to its end (findings, summaries, the results cache): per own character. */
  resultBytesPerOwnChar: 13,
  /** What any type checker computes first (MB), paid again by each new one. */
  checkerBaseMb: 40,
  /** What a type checker adds per character of the own files it checks, in a small slice. */
  checkerBytesPerOwnChar: 112,
  /** A large checker's cost (MB), before its share per character (`wideCheckerBytesPerOwnChar`). */
  wideCheckerMb: 400,
  /** What a type checker adds per character of the own files it checks, in a large slice. */
  wideCheckerBytesPerOwnChar: 40,
  /** The share of the budget the estimate may fill. */
  usableShare: 0.9,
  /** The fewest files a type checker is started for; a budget that allows fewer is too small. */
  minFilesPerChecker: 200,
};

/** One project's part of the plan. */
export type ProjectPlan = {
  readonly tsconfig: string;
  /** Its own files. */
  readonly files: number;
  /** How many type checkers share them, one after the other (1: one for all). */
  readonly slices: number;
  /** The files of each, the last one's fewer. */
  readonly filesPerChecker: number;
};

export type MemoryPlan =
  | { readonly kind: "fits"; readonly budgetMb: number; readonly projects: readonly ProjectPlan[] }
  | {
      readonly kind: "below-floor";
      readonly budgetMb: number;
      /** The least budget the plan fits in, rounded up to 256 MB. */
      readonly neededMb: number;
      /** Files and text of the project that needs it. */
      readonly tsconfig: string;
      readonly size: ProgramSize;
    };

const MB = 1024 * 1024;

function parsedMb(size: ProgramSize): number {
  return (
    MEMORY_MODEL.parsedBaseMb +
    (MEMORY_MODEL.parsedBytesPerCodeChar * size.codeChars +
      MEMORY_MODEL.parsedBytesPerFile * size.files) /
      MB
  );
}

/**
 * A checker of `files` of the project's own files, at their average length. One checker for all of
 * them is bounded by the large line too; a slice is not: the types a project makes are not spread
 * evenly over its files, and one slice of three was measured making 475,000 of the 590,000 types
 * one checker makes for all files (`--max-memory 4096` on the larger app above: a higher peak
 * than one checker's).
 */
function checkerMb(size: ProgramSize, files: number): number {
  const chars = size.ownFiles === 0 ? 0 : (size.ownChars * files) / size.ownFiles;
  const small = (MEMORY_MODEL.checkerBytesPerOwnChar * chars) / MB;
  if (files < size.ownFiles) return MEMORY_MODEL.checkerBaseMb + small;
  const large = MEMORY_MODEL.wideCheckerMb + (MEMORY_MODEL.wideCheckerBytesPerOwnChar * chars) / MB;
  return MEMORY_MODEL.checkerBaseMb + Math.min(small, large);
}

/** The most own files one checker of a slice can take within `roomMb` (after its base). */
function filesWithin(size: ProgramSize, roomMb: number): number {
  if (size.ownChars === 0) return size.ownFiles;
  const charsPerFile = size.ownChars / size.ownFiles;
  return Math.floor((roomMb * MB) / (MEMORY_MODEL.checkerBytesPerOwnChar * charsPerFile));
}

/**
 * The plan for a check of `projects` (in the order the file phase reaches them) within `budgetMb`:
 * how many own files of each project share one type checker. `keepsPrograms`: the programs stay
 * built to the end (fixes are tried), so every program counts at once; otherwise one at a time.
 */
export function planMemory(
  budgetMb: number,
  projects: readonly { readonly tsconfig: string; readonly size: ProgramSize }[],
  keepsPrograms: boolean,
): MemoryPlan {
  const usable = budgetMb * MEMORY_MODEL.usableShare;
  const results =
    (MEMORY_MODEL.resultBytesPerOwnChar *
      projects.reduce((sum, project) => sum + project.size.ownChars, 0)) /
    MB;
  const planned: ProjectPlan[] = [];
  /** The programs and checkers of the projects before this one, when they are kept. */
  let kept = 0;
  let worst: { neededMb: number; tsconfig: string; size: ProgramSize } | undefined;
  for (const [at, { tsconfig, size }] of projects.entries()) {
    const later = keepsPrograms
      ? projects.slice(at + 1).reduce((sum, project) => sum + parsedMb(project.size), 0)
      : 0;
    const fixed = MEMORY_MODEL.baseMb + results + kept + later + parsedMb(size);
    const least = Math.min(size.ownFiles, MEMORY_MODEL.minFilesPerChecker);
    // One checker for all files, priced by the large line too, can cost less than the smallest
    // slice (a few hundred long files): the floor is the lesser.
    const whole = fixed + checkerMb(size, size.ownFiles);
    const floor = Math.min(whole, fixed + checkerMb(size, least));
    if (floor > usable) {
      const neededMb = Math.ceil(floor / MEMORY_MODEL.usableShare / 256) * 256;
      if (worst === undefined || neededMb > worst.neededMb) worst = { neededMb, tsconfig, size };
      continue;
    }
    // One checker for all files when it fits; else the most files a slice can take, at least
    // `least`, which fits as checked above.
    const room = usable - fixed - MEMORY_MODEL.checkerBaseMb;
    const slices =
      whole <= usable
        ? 1
        : Math.max(1, Math.ceil(size.ownFiles / Math.max(least, filesWithin(size, room))));
    const filesPerChecker = Math.ceil(size.ownFiles / slices);
    planned.push({ tsconfig, files: size.ownFiles, slices, filesPerChecker });
    if (keepsPrograms) kept += parsedMb(size) + checkerMb(size, filesPerChecker);
  }
  if (worst !== undefined) return { kind: "below-floor", budgetMb, ...worst };
  return { kind: "fits", budgetMb, projects: planned };
}

function count(n: number): string {
  return n.toLocaleString("en-US");
}

/**
 * The plan as stateward prints it once, before the check: "memory budget 3,072 MB: 4 slices of
 * about 900 files". Undefined when every project keeps one type checker (nothing to say).
 * `shown` names a project's tsconfig as the reader would type it.
 */
export function describePlan(
  plan: Extract<MemoryPlan, { kind: "fits" }>,
  shown: (tsconfig: string) => string,
): string | undefined {
  const sliced = plan.projects.filter((project) => project.slices > 1);
  if (sliced.length === 0) return undefined;
  const slicesOf = (project: ProjectPlan): string =>
    `${count(project.slices)} slices of about ${count(project.filesPerChecker)} files`;
  const parts =
    plan.projects.length === 1
      ? sliced.map(slicesOf)
      : sliced.map((project) => `\`${shown(project.tsconfig)}\` in ${slicesOf(project)}`);
  return `memory budget ${count(plan.budgetMb)} MB: ${parts.join(", ")}`;
}

/** The budget is below what parsing and binding the project needs: the check does not start. */
export class MemoryBudgetError extends Error {
  readonly hint: string;

  constructor(plan: Extract<MemoryPlan, { kind: "below-floor" }>, shown: string) {
    super(
      `memory budget ${count(plan.budgetMb)} MB is below the ${count(plan.neededMb)} MB \`${shown}\` needs: ${count(plan.size.files)} files to parse and bind, ${count(Math.round(plan.size.chars / 1e6))} million characters`,
    );
    this.name = "MemoryBudgetError";
    this.hint = `set \`--max-memory ${String(plan.neededMb)}\` or \`maxMemory: ${String(plan.neededMb)}\` in the config, or more`;
  }
}

/** What makes a limit tight, and what a raised limit leaves free. */
export const TIGHT_MEMORY = {
  /** The share of the limit the parsed programs, results and base may take for a raised limit to be enough. */
  fixedShareOfRaised: 0.5,
  /** A raised limit is rounded up to a multiple of this (MB). */
  roundMb: 512,
};

/** A limit too tight for the heap guard to free enough room (`tightMemory`). */
export type TightMemory = {
  readonly limitMb: number;
  /** The parsed code, the results kept and one checker of the guard's least files (MB). */
  readonly neededMb: number;
  /** The project that needs it. */
  readonly tsconfig: string;
  /**
   * The limit that leaves the fixed part under half of it, rounded up to 512 MB, or undefined when
   * the machine cannot give that much.
   */
  readonly suggestedMb: number | undefined;
  /** The memory the machine (or its container) can give the command (MB). */
  readonly machineMb: number;
};

/**
 * Whether `limitMb` is tight for the projects: the fixed part of the plan (the base, the results,
 * the parsed programs) and one checker of the heap guard's least files take more than the guard's
 * share of the limit, so renewing a checker cannot free enough room. Decided from the input only,
 * before anything is built; undefined when it is not tight.
 */
export function tightMemory({
  limitMb,
  projects,
  keepsPrograms,
  machineMb,
}: {
  limitMb: number;
  projects: readonly { readonly tsconfig: string; readonly size: ProgramSize }[];
  keepsPrograms: boolean;
  machineMb: number;
}): TightMemory | undefined {
  const results =
    (MEMORY_MODEL.resultBytesPerOwnChar *
      projects.reduce((sum, project) => sum + project.size.ownChars, 0)) /
    MB;
  let worst: { fixedMb: number; neededMb: number; tsconfig: string } | undefined;
  for (const { tsconfig, size } of projects) {
    const others = keepsPrograms
      ? projects.reduce((sum, project) => sum + parsedMb(project.size), 0) - parsedMb(size)
      : 0;
    const fixedMb = MEMORY_MODEL.baseMb + results + others + parsedMb(size);
    const neededMb =
      fixedMb + checkerMb(size, Math.min(size.ownFiles, HEAP_GUARD.minFilesPerChecker));
    if (
      neededMb > limitMb * HEAP_GUARD.autoShare &&
      (worst === undefined || neededMb > worst.neededMb)
    ) {
      worst = { fixedMb, neededMb, tsconfig };
    }
  }
  if (worst === undefined) return undefined;
  const raised =
    Math.ceil(worst.fixedMb / TIGHT_MEMORY.fixedShareOfRaised / TIGHT_MEMORY.roundMb) *
    TIGHT_MEMORY.roundMb;
  return {
    limitMb,
    neededMb: Math.round(worst.neededMb),
    tsconfig: worst.tsconfig,
    suggestedMb: raised <= machineMb ? raised : undefined,
    machineMb: Math.floor(machineMb),
  };
}

/** What stateward says before a check whose limit is tight: the fact, then the way to raise the limit. */
export function describeTight(tight: TightMemory): string {
  const headline = `memory is tight: the parsed code and one type checker need about ${count(tight.neededMb)} MB of the ${count(tight.limitMb)} MB limit, so the check may be slow or run out of memory`;
  const fix =
    tight.suggestedMb === undefined
      ? `this machine can give about ${count(tight.machineMb)} MB, which is not enough to raise the limit; use a machine with more memory`
      : `raise the limit with \`--max-memory ${String(tight.suggestedMb)}\` or \`maxMemory: ${String(tight.suggestedMb)}\` in the config`;
  return `${headline}\n  = fix: ${fix}`;
}

/** The check does not start: the developer chose to stop when the limit is tight. */
export class TightMemoryDeclined extends Error {
  constructor(readonly tight: TightMemory) {
    super(describeTight(tight));
    this.name = "TightMemoryDeclined";
  }
}
