import type { HeapReader } from "./heap-guard.js";

/**
 * When a project's type checker is renewed: a new checker on the same parsed program, so what the
 * old one computed can be collected (`ProjectUnit.renewChecker`). Chosen per run. The findings do
 * not depend on the choice (`CheckerSlicing.reversed` tests it): it changes the memory and the
 * time of a run, never its findings. The engine asks `RenewalPolicy.ask` before each file and tells
 * `RenewalPolicy.renewed` after each renewal, whoever asked for it.
 *
 * - `auto`: the slices the memory plan asks for (`memory-plan.ts`), and a guard on the live heap.
 * - `one`: one checker per project, never renewed: the fastest where the machine has room.
 * - `files`: a new checker every `files` files of a project, from the input only: the same slices
 *   on every machine.
 * - `heap`: the guard alone, at `share` of the process's heap limit.
 */
export type CheckerStrategy =
  | { readonly kind: "auto" }
  | { readonly kind: "one" }
  | { readonly kind: "files"; readonly files: number }
  | { readonly kind: "heap"; readonly share: number };

/**
 * The heap guard's numbers. A guard, not a measurement: `memory-plan.ts` estimates a checker from
 * the size of the code, fitted on a few projects, and a project with denser types holds several
 * times that estimate. The live heap says when that happened.
 */
export const HEAP_GUARD = {
  /** The share of the heap limit `auto` renews at. */
  autoShare: 0.7,
  /** The range of `heap`'s share. */
  shareRange: { least: 0.5, most: 0.9 },
  /**
   * The share of the heap limit a checker itself must have added since it started (the heap at its
   * first file) before the guard renews it: a new checker frees only what the old one added, so a
   * heap full of the parsed program alone is not renewed over and over.
   */
  minGrowthShare: 0.15,
  /** The fewest files a checker checks before the guard may renew it: a new one pays its start again. */
  minFilesPerChecker: 50,
} as const;

/** How many more processes a run that runs out of memory may start, when nothing says otherwise. */
export const DEFAULT_RESTARTS = 4;
/** The most `restarts` may be. */
export const MAX_RESTARTS = 9;
/** The fewest files `files` may ask for. */
export const MIN_FILES_PER_CHECKER = 1;

/** The strategy as the config writes it (`slices`). */
export type CheckerSetting =
  "auto" | "one" | { readonly files: number } | { readonly heapShare: number };

/** What the engine knows before a file: where it is, and what its checker has done so far. */
export type RenewalQuestion = {
  readonly tsconfig: string;
  /** The file's place in its project's list (0-based). */
  readonly position: number;
  /** Files this project's checker has checked, not counting results taken from the cache. */
  readonly checkedSince: number;
  /** Whether every rule's result on this file comes from the cache (it asks nothing of the checker). */
  readonly fromCache: boolean;
};

/** Why a checker is renewed. */
export type Renewal =
  | { readonly kind: "files" }
  | { readonly kind: "heap"; readonly usedBytes: number; readonly limitBytes: number };

/** The question the engine asks of a strategy before each file. */
export type RenewalAsk = (question: RenewalQuestion) => Renewal | undefined;

/**
 * What the engine asks of a strategy (`ask`) and tells it (`renewed`: a project's checker was
 * renewed, for any reason, so what the strategy knows of that checker is out of date).
 */
export type RenewalPolicy = {
  readonly ask: RenewalAsk;
  readonly renewed: (tsconfig: string) => void;
};

/** What the guard saw when it renewed a checker: for `--verbose`. */
export type GuardRenewal = {
  readonly tsconfig: string;
  /** Own files the old checker had checked. */
  readonly files: number;
  readonly usedBytes: number;
  readonly limitBytes: number;
};

/** A policy that keeps nothing between questions. */
function stateless(ask: RenewalAsk): RenewalPolicy {
  return { ask, renewed: () => undefined };
}

const never: RenewalPolicy = stateless(() => undefined);

/** A new checker every `files` files of a project, counted from its first. */
function everyFiles(files: number): RenewalPolicy {
  return stateless(({ position }) =>
    position > 0 && position % files === 0 ? { kind: "files" } : undefined,
  );
}

/** The slices of a memory plan: `perChecker` says how many files a project's checker has. */
function plannedFiles(perChecker: (tsconfig: string) => number | undefined): RenewalPolicy {
  return stateless((question) => {
    const files = perChecker(question.tsconfig);
    return files === undefined ? undefined : everyFiles(files).ask(question);
  });
}

/**
 * A new checker once the heap holds `share` of its limit and the checker has added at least
 * `minGrowthShare` of the limit since its first file, after `minFilesPerChecker` files. Garbage
 * counts in `usedBytes()`, so the cheap reading only rules a renewal out; it is confirmed on the
 * live heap (`liveBytes()`, a full collection), and a refusal waits `minFilesPerChecker` more files
 * before it is asked again. The heap at a checker's first file is read with the cheap reading (an
 * upper bound, so the growth is never overstated), and lowered by every later reading, since the
 * old checker's garbage is collected after the first files: no collection is forced where nothing
 * can be renewed yet. A renewal (`renewed`, whoever asked for it) starts the count again.
 */
function whenHeapHolds(share: number, heap: HeapReader | undefined): RenewalPolicy {
  /** What the guard knows of each project's current checker. */
  const checkers = new Map<string, { startedAt: number; askAgainAt: number }>();
  const holds = (bytes: number, limit: number, start: number): boolean =>
    bytes >= limit * share && bytes - start >= limit * HEAP_GUARD.minGrowthShare;
  return {
    ask: ({ tsconfig, checkedSince, fromCache }) => {
      if (heap === undefined || fromCache) return undefined;
      const known = checkers.get(tsconfig);
      if (known === undefined) {
        checkers.set(tsconfig, {
          startedAt: heap.usedBytes(),
          askAgainAt: HEAP_GUARD.minFilesPerChecker,
        });
        return undefined;
      }
      // Right after a renewal the old checker is still garbage in the cheap reading: the lowest
      // reading since then is the closest to the new checker's start (never below it).
      const used = heap.usedBytes();
      known.startedAt = Math.min(known.startedAt, used);
      if (checkedSince < known.askAgainAt) return undefined;
      if (!holds(used, heap.limitBytes, known.startedAt)) return undefined;
      const usedBytes = heap.liveBytes();
      known.startedAt = Math.min(known.startedAt, usedBytes);
      if (holds(usedBytes, heap.limitBytes, known.startedAt)) {
        return { kind: "heap", usedBytes, limitBytes: heap.limitBytes };
      }
      known.askAgainAt = checkedSince + HEAP_GUARD.minFilesPerChecker;
      return undefined;
    },
    renewed: (tsconfig) => {
      checkers.delete(tsconfig);
    },
  };
}

/** The first of `asks` that answers. */
function firstOf(...policies: readonly RenewalPolicy[]): RenewalPolicy {
  return {
    ask: (question) => {
      for (const policy of policies) {
        const answer = policy.ask(question);
        if (answer !== undefined) return answer;
      }
      return undefined;
    },
    renewed: (tsconfig) => {
      for (const policy of policies) policy.renewed(tsconfig);
    },
  };
}

/**
 * The question of `strategy`. `planned` is the memory plan's slices (only `auto` follows them);
 * `heap` is read by `auto` and `heap`, and is left out where the guard does not run (the
 * language server).
 */
export function renewalAsk(
  strategy: CheckerStrategy,
  inputs: {
    readonly planned?: ((tsconfig: string) => number | undefined) | undefined;
    readonly heap?: HeapReader | undefined;
  } = {},
): RenewalPolicy {
  switch (strategy.kind) {
    case "auto":
      return firstOf(
        inputs.planned === undefined ? never : plannedFiles(inputs.planned),
        whenHeapHolds(HEAP_GUARD.autoShare, inputs.heap),
      );
    case "one":
      return never;
    case "files":
      return everyFiles(strategy.files);
    case "heap":
      return whenHeapHolds(strategy.share, inputs.heap);
    default: {
      const unreachable: never = strategy;
      return unreachable;
    }
  }
}

/** A new checker every `files` files, for tests that fix the slices. */
export const renewEveryFiles = everyFiles;

/** Tells `renewed` of each renewal the heap caused (`--verbose`). */
export function reporting(
  policy: RenewalPolicy,
  renewed: ((renewal: GuardRenewal) => void) | undefined,
): RenewalPolicy {
  if (renewed === undefined) return policy;
  return {
    ...policy,
    ask: (question) => {
      const answer = policy.ask(question);
      if (answer?.kind === "heap") {
        renewed({
          tsconfig: question.tsconfig,
          files: question.checkedSince,
          usedBytes: answer.usedBytes,
          limitBytes: answer.limitBytes,
        });
      }
      return answer;
    },
  };
}

/** The strategy a config's `slices` (already checked) asks for. */
export function strategyOfSetting(setting: CheckerSetting | undefined): CheckerStrategy {
  if (setting === undefined || setting === "auto") return { kind: "auto" };
  if (setting === "one") return { kind: "one" };
  return "files" in setting
    ? { kind: "files", files: setting.files }
    : { kind: "heap", share: setting.heapShare };
}

const LIST = "auto, one, files:<n> or heap:<share>";

/** A strategy, or what is wrong with the text: `where` names the option, for the message. */
export type StrategyResult =
  | { readonly ok: true; readonly value: CheckerSetting }
  | { readonly ok: false; readonly error: string };

/**
 * The strategy `text` names, as `--slices` and `STATEWARD_SLICES` write it: `auto`, `one`,
 * `files:<n>` or `heap:<share>`. A message says what to write the way `where` is written.
 */
export function parseSlicesText(text: string, where: string): StrategyResult {
  const got = `"${text}"`;
  if (text === "auto" || text === "one") return { ok: true, value: text };
  const files = /^files:(\d+)$/.exec(text);
  if (files !== null) return filesSetting(Number(files[1]), where, "files:500", got);
  const heap = /^heap:(\d*\.?\d+)$/.exec(text);
  if (heap !== null) return heapSetting(Number(heap[1]), where, "heap:0.7", got);
  return { ok: false, error: `${where} must be ${LIST}, got ${got}` };
}

/**
 * `files` for a config's `slices: { files }` or the text `files:<n>`; `example` is how the
 * caller writes it, and `got` what the caller was given, as the caller wrote it.
 */
export function filesSetting(
  files: number,
  where: string,
  example: string,
  got: string,
): StrategyResult {
  return Number.isInteger(files) && files >= MIN_FILES_PER_CHECKER
    ? { ok: true, value: { files } }
    : {
        ok: false,
        error: `${where} needs a whole number of files, at least ${String(MIN_FILES_PER_CHECKER)} (like ${example}), got ${got}`,
      };
}

/** `heapShare` for a config's `slices: { heapShare }` or the text `heap:<share>` (as `filesSetting`). */
export function heapSetting(
  share: number,
  where: string,
  example: string,
  got: string,
): StrategyResult {
  const { least, most } = HEAP_GUARD.shareRange;
  return share >= least && share <= most
    ? { ok: true, value: { heapShare: share } }
    : {
        ok: false,
        error: `${where} needs a share of the heap from ${String(least)} to ${String(most)} (like ${example}), got ${got}`,
      };
}

/** `--restarts` and `STATEWARD_RESTARTS`: a whole number from 0 to `MAX_RESTARTS`. */
export type RestartsResult =
  { readonly ok: true; readonly value: number } | { readonly ok: false; readonly error: string };

export function parseRestartsText(text: string, where: string): RestartsResult {
  const value = /^\d+$/.test(text) ? Number(text) : Number.NaN;
  return isRestarts(value)
    ? { ok: true, value }
    : {
        ok: false,
        error: `${where} must be a whole number from 0 to ${String(MAX_RESTARTS)}, got "${text}"`,
      };
}

/** Whether `value` is a number of restarts stateward accepts. */
export function isRestarts(value: unknown): value is number {
  return (
    typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_RESTARTS
  );
}
