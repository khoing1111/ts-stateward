import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  HEAP_GUARD,
  createChecker,
  createTimingRecorder,
  emptyCache,
  parseSlicesText,
  parseConfig,
  parseRestartsText,
  renewalAsk,
  strategyOfSetting,
} from "../src/internal.js";
import type {
  CheckerStrategy,
  GuardRenewal,
  HeapReader,
  RenewalAsk,
  RenewalQuestion,
  ResultCache,
} from "../src/internal.js";
import { callProbe, plugin as probe } from "./probe-plugin.js";

const LIMIT = 1000;
const TSCONFIG = "/p/tsconfig.json";

/** A heap that reports `used` of a limit of 1000 bytes, and how often it was read. */
function fakeHeap(used: number): HeapReader & { reads: () => number } {
  let reads = 0;
  return {
    limitBytes: LIMIT,
    usedBytes: () => {
      reads += 1;
      return used;
    },
    liveBytes: () => used,
    reads: () => reads,
  };
}

/** A heap whose readings are set by the test: `used` counts garbage, `live` does not. */
function settableHeap(used: number): HeapReader & { used: number; live: number } {
  const heap = {
    used,
    live: used,
    limitBytes: LIMIT,
    usedBytes: () => heap.used,
    liveBytes: () => heap.live,
  };
  return heap;
}

/** A heap that reads `shares` of the limit one reading after another, then the last for good. */
function scriptedHeap(shares: readonly number[]): HeapReader {
  let at = 0;
  let last = 0;
  return {
    limitBytes: LIMIT,
    usedBytes: () => {
      last = (shares[Math.min(at, shares.length - 1)] ?? 0) * LIMIT;
      at += 1;
      return last;
    },
    liveBytes: () => last,
  };
}

/** A heap that holds `first` of the limit at the first reading and `step` more at each next one. */
function risingHeap(first: number, step: number): HeapReader {
  let used = first * LIMIT - step * LIMIT;
  const read = (): number => {
    used += step * LIMIT;
    return used;
  };
  return { limitBytes: LIMIT, usedBytes: read, liveBytes: read };
}

const question = (overrides: Partial<RenewalQuestion>): RenewalQuestion => ({
  tsconfig: TSCONFIG,
  position: 10,
  checkedSince: 10,
  fromCache: false,
  ...overrides,
});

/** The question of a strategy, as the engine asks it. */
function askOf(
  strategy: CheckerStrategy,
  inputs: Parameters<typeof renewalAsk>[1] = {},
): RenewalAsk {
  return renewalAsk(strategy, inputs).ask;
}

/** Moves a settable heap to `share` of the limit, live and used alike. */
function holding(heap: { used: number; live: number }, share: number): void {
  heap.used = share * LIMIT;
  heap.live = share * LIMIT;
}

describe("each strategy's question", () => {
  it("one: never renews", () => {
    const ask = askOf({ kind: "one" }, { planned: () => 1, heap: fakeHeap(LIMIT) });
    expect(ask(question({ position: 100, checkedSince: 100 }))).toBeUndefined();
  });

  it("files: renews every n files of the input, whatever the heap or the plan", () => {
    const heap = fakeHeap(LIMIT);
    const ask = askOf({ kind: "files", files: 50 }, { planned: () => 7, heap });
    const renewsAt = [0, 1, 49, 50, 51, 100].filter(
      (position) => ask(question({ position, checkedSince: 0 })) !== undefined,
    );
    expect(renewsAt).toEqual([50, 100]);
    // A file taken from the cache still counts as a place in the list.
    expect(ask(question({ position: 50, fromCache: true }))).toEqual({ kind: "files" });
    expect(heap.reads()).toBe(0);
  });

  it("heap: renews at its share of the limit once 50 files were checked, and not before", () => {
    const heap = settableHeap(0.1 * LIMIT);
    const ask = askOf({ kind: "heap", share: 0.6 }, { heap });
    expect(ask(question({ checkedSince: 0 }))).toBeUndefined();
    holding(heap, 0.6);
    expect(ask(question({ checkedSince: HEAP_GUARD.minFilesPerChecker - 1 }))).toBeUndefined();
    expect(ask(question({ checkedSince: HEAP_GUARD.minFilesPerChecker }))).toEqual({
      kind: "heap",
      usedBytes: 0.6 * LIMIT,
      limitBytes: LIMIT,
    });
    const below = settableHeap(0.1 * LIMIT);
    const askBelow = askOf({ kind: "heap", share: 0.6 }, { heap: below });
    askBelow(question({ checkedSince: 0 }));
    holding(below, 0.59);
    expect(askBelow(question({ checkedSince: 500 }))).toBeUndefined();
  });

  it("heap: reads the heap cheaply at a checker's first file, and never for a cached file", () => {
    const heap = fakeHeap(LIMIT);
    let live = 0;
    const counted = { ...heap, liveBytes: () => (live += 1) };
    const ask = askOf({ kind: "heap", share: 0.5 }, { heap: counted });
    ask(question({ checkedSince: 10, fromCache: true }));
    expect(heap.reads()).toBe(0);
    ask(question({ checkedSince: 0 }));
    expect(heap.reads()).toBe(1);
    // No full collection to start a checker's count (item: it would cost one per project).
    expect(live).toBe(0);
  });

  it("heap without a reader renews nothing", () => {
    expect(askOf({ kind: "heap", share: 0.5 })(question({ checkedSince: 500 }))).toBeUndefined();
  });

  it("heap: does not renew a checker that has not grown, however full the heap is", () => {
    // The parsed program holds 75% of the limit; the checker adds 5% in 50 files.
    const heap = settableHeap(0.75 * LIMIT);
    const ask = askOf({ kind: "auto" }, { heap });
    expect(ask(question({ checkedSince: 0 }))).toBeUndefined();
    holding(heap, 0.8);
    for (const checkedSince of [50, 100, 150]) {
      expect(ask(question({ checkedSince }))).toBeUndefined();
    }
    // Past 15% of the limit above the heap at the checker's first file, it renews.
    holding(heap, 0.91);
    expect(ask(question({ checkedSince: 200 }))?.kind).toBe("heap");
  });

  it("heap: a renewal starts the count again, from the heap the new checker starts with", () => {
    const heap = settableHeap(0.5 * LIMIT);
    const policy = renewalAsk({ kind: "auto" }, { heap });
    expect(policy.ask(question({ checkedSince: 0 }))).toBeUndefined();
    holding(heap, 0.8);
    expect(policy.ask(question({ checkedSince: 50 }))?.kind).toBe("heap");
    // The engine renews, counts the file, and asks again with 1 file checked. The heap drops,
    // and stays above where the first checker started.
    policy.renewed(TSCONFIG);
    holding(heap, 0.65);
    expect(policy.ask(question({ checkedSince: 1 }))).toBeUndefined();
    // Above the share, and 0.22 above the first checker's start, but only 0.07 above its own.
    holding(heap, 0.72);
    expect(policy.ask(question({ checkedSince: 51 }))).toBeUndefined();
    holding(heap, 0.82);
    expect(policy.ask(question({ checkedSince: 101 }))?.kind).toBe("heap");
  });

  it("heap: a renewal the plan asked for resets the guard too", () => {
    const heap = settableHeap(0.1 * LIMIT);
    const policy = renewalAsk({ kind: "auto" }, { planned: () => 100, heap });
    policy.ask(question({ position: 1, checkedSince: 0 }));
    holding(heap, 0.9);
    expect(policy.ask(question({ position: 100, checkedSince: 100 }))).toEqual({ kind: "files" });
    policy.renewed(TSCONFIG);
    // The new checker starts from what the heap holds now (90%).
    expect(policy.ask(question({ position: 101, checkedSince: 1 }))).toBeUndefined();
    expect(policy.ask(question({ position: 160, checkedSince: 60 }))).toBeUndefined();
  });

  it("heap: the old checker's garbage at a renewal does not raise the new checker's start", () => {
    const heap = settableHeap(0.1 * LIMIT);
    const policy = renewalAsk({ kind: "heap", share: 0.7 }, { heap });
    policy.ask(question({ checkedSince: 0 }));
    holding(heap, 0.9);
    expect(policy.ask(question({ checkedSince: 50 }))?.kind).toBe("heap");
    policy.renewed(TSCONFIG);
    // The cheap reading still counts the old checker; it is collected after a few files.
    expect(policy.ask(question({ checkedSince: 1 }))).toBeUndefined();
    holding(heap, 0.4);
    expect(policy.ask(question({ checkedSince: 10 }))).toBeUndefined();
    // The new checker grew from 40% to 80%: renewed again, not left to run out of memory.
    holding(heap, 0.8);
    expect(policy.ask(question({ checkedSince: 60 }))?.kind).toBe("heap");
  });

  it("heap: garbage is not growth: the live heap confirms, and a refusal waits 50 files", () => {
    const heap = settableHeap(0.6 * LIMIT);
    const ask = askOf({ kind: "heap", share: 0.7 }, { heap });
    expect(ask(question({ checkedSince: 0 }))).toBeUndefined();
    // 90% in use, but 60% of it is live: collecting would free nothing the checker added.
    heap.used = 0.9 * LIMIT;
    expect(ask(question({ checkedSince: 50 }))).toBeUndefined();
    heap.live = 0.9 * LIMIT;
    // Refused at 50: not asked again before 100.
    expect(ask(question({ checkedSince: 99 }))).toBeUndefined();
    expect(ask(question({ checkedSince: 100 }))).toEqual({
      kind: "heap",
      usedBytes: 0.9 * LIMIT,
      limitBytes: LIMIT,
    });
  });

  it("auto: the planned slices, and the heap at 70%, whichever comes first", () => {
    const planned = (tsconfig: string) => (tsconfig === TSCONFIG ? 20 : undefined);
    const heap = settableHeap(0.1 * LIMIT);
    const full = askOf({ kind: "auto" }, { planned, heap });
    full(question({ position: 1, checkedSince: 0 }));
    holding(heap, 1);
    expect(full(question({ position: 20, checkedSince: 3 }))).toEqual({ kind: "files" });
    expect(full(question({ position: 21, checkedSince: 50 }))?.kind).toBe("heap");
    expect(full(question({ position: 21, checkedSince: 49 }))).toBeUndefined();
    expect(full(question({ tsconfig: "/other", position: 20, checkedSince: 3 }))).toBeUndefined();
    const lowHeap = settableHeap(0.1 * LIMIT);
    const low = askOf({ kind: "auto" }, { planned, heap: lowHeap });
    low(question({ position: 1, checkedSince: 0 }));
    holding(lowHeap, 0.69);
    expect(low(question({ position: 21, checkedSince: 500 }))).toBeUndefined();
  });

  it("auto without a reader (the language server) follows the plan alone", () => {
    const ask = askOf({ kind: "auto" }, { planned: () => 20 });
    expect(ask(question({ position: 40, checkedSince: 500 }))).toEqual({ kind: "files" });
    expect(ask(question({ position: 41, checkedSince: 500 }))).toBeUndefined();
  });

  it("reads the process's own heap limit, not the machine's memory", async () => {
    const { processHeap } = await import("../src/internal.js");
    const { getHeapStatistics } = await import("node:v8");
    expect(processHeap()?.limitBytes).toBe(getHeapStatistics().heap_size_limit);
  });
});

describe("the strategy as it is written", () => {
  it("reads the text of a flag or an environment variable", () => {
    expect(parseSlicesText("auto", "--slices")).toEqual({ ok: true, value: "auto" });
    expect(parseSlicesText("one", "--slices")).toEqual({ ok: true, value: "one" });
    expect(parseSlicesText("files:500", "--slices")).toEqual({
      ok: true,
      value: { files: 500 },
    });
    expect(parseSlicesText("heap:0.6", "--slices")).toEqual({
      ok: true,
      value: { heapShare: 0.6 },
    });
    expect(strategyOfSetting({ files: 500 })).toEqual({ kind: "files", files: 500 });
    expect(strategyOfSetting({ heapShare: 0.6 })).toEqual({ kind: "heap", share: 0.6 });
    expect(strategyOfSetting(undefined)).toEqual({ kind: "auto" });
  });

  it("refuses a value with a plain message", () => {
    expect(parseSlicesText("many", "--slices")).toEqual({
      ok: false,
      error: '--slices must be auto, one, files:<n> or heap:<share>, got "many"',
    });
    expect(parseSlicesText("files:0", "STATEWARD_SLICES")).toEqual({
      ok: false,
      error:
        'STATEWARD_SLICES needs a whole number of files, at least 1 (like files:500), got "files:0"',
    });
    expect(parseSlicesText("heap:0.95", "--slices")).toEqual({
      ok: false,
      error: '--slices needs a share of the heap from 0.5 to 0.9 (like heap:0.7), got "heap:0.95"',
    });
    expect(parseSlicesText("heap:0.3", "--slices").ok).toBe(false);
  });

  it("reads restarts from 0 to 9", () => {
    expect(parseRestartsText("0", "--restarts")).toEqual({ ok: true, value: 0 });
    expect(parseRestartsText("9", "--restarts")).toEqual({ ok: true, value: 9 });
    for (const bad of ["10", "-1", "two", "1.5", ""]) {
      expect(parseRestartsText(bad, "--restarts")).toEqual({
        ok: false,
        error: `--restarts must be a whole number from 0 to 9, got "${bad}"`,
      });
    }
  });
});

describe("the config's slices and restarts", () => {
  const dir = path.resolve(".");
  const parse = (extra: Record<string, unknown>) =>
    parseConfig({ preset: "recommended", plugins: [], ...extra }, dir);

  it("takes the four forms, and restarts from 0 to 9", () => {
    for (const slices of ["auto", "one", { files: 300 }, { heapShare: 0.6 }] as const) {
      const parsed = parse({ slices, restarts: 0 });
      expect(parsed.ok && parsed.value.slices).toEqual(slices);
      expect(parsed.ok && parsed.value.restarts).toBe(0);
    }
    const none = parse({});
    expect(none.ok && none.value.slices).toBeUndefined();
    expect(none.ok && none.value.restarts).toBeUndefined();
  });

  it("refuses bad values with a message that says what to write", () => {
    const messages = (extra: Record<string, unknown>) => {
      const parsed = parse(extra);
      return parsed.ok ? [] : parsed.errors;
    };
    expect(messages({ slices: "few" })).toEqual([
      'slices must be "auto", "one", { files: <n> } or { heapShare: <share> }, got "few"',
    ]);
    // In the config's spelling, with what was given as it was written.
    expect(messages({ slices: { files: 0 } })).toEqual([
      "slices.files needs a whole number of files, at least 1 (like { files: 500 }), got 0",
    ]);
    expect(messages({ slices: { heapShare: 0.95 } })).toEqual([
      "slices.heapShare needs a share of the heap from 0.5 to 0.9 (like { heapShare: 0.7 }), got 0.95",
    ]);
    expect(messages({ slices: { files: 5, heapShare: 0.6 } })).toHaveLength(1);
    expect(messages({ restarts: 12 })).toEqual([
      "restarts must be a whole number from 0 to 9, got 12",
    ]);
  });
});

describe("a check with each strategy", () => {
  const FILES = 130;
  let dir = "";
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), "stateward-strategy-"));
    writeFileSync(
      path.join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          strict: true,
          module: "NodeNext",
          moduleResolution: "NodeNext",
          target: "ES2022",
          noEmit: true,
          types: [],
        },
        include: ["*.ts"],
      }),
    );
    writeFileSync(
      path.join(dir, "a.ts"),
      "export function greet(name: string): string {\n  return `hi ${name}`;\n}\n",
    );
    for (let at = 0; at < FILES; at += 1) {
      writeFileSync(
        path.join(dir, `f${String(at).padStart(3, "0")}.ts`),
        `import { greet } from "./a.js";\nexport const v${String(at)} = greet("x${String(at)}");\n`,
      );
    }
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const configOf = () => {
    const parsed = parseConfig(
      { preset: "recommended", plugins: [probe({ calls: callProbe })] },
      dir,
    );
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    return parsed.value;
  };

  function run(strategy: CheckerStrategy | undefined, heap?: HeapReader, cache?: ResultCache) {
    const renewals: GuardRenewal[] = [];
    const recorder = createTimingRecorder();
    const result = createChecker({
      config: configOf(),
      cwd: dir,
      cache: cache ?? false,
      timing: recorder,
      ...(strategy === undefined
        ? {}
        : {
            checkers: {
              strategy,
              ...(heap === undefined ? {} : { heap }),
              renewed: (renewal: GuardRenewal) => renewals.push(renewal),
            },
          }),
    }).check();
    return { result, renewals, checkers: recorder.result().checkers.map((entry) => entry.count) };
  }

  it("gives the same findings with one checker, every 50 files, and the heap forced to renew", () => {
    const one = run({ kind: "one" });
    const everyFifty = run({ kind: "files", files: 50 });
    const byHeap = run({ kind: "heap", share: 0.5 }, risingHeap(0.5, 0.2));
    const auto = run({ kind: "auto" }, risingHeap(0.5, 0.2));
    expect(one.result.findings).toHaveLength(FILES);
    for (const other of [everyFifty, byHeap, auto]) {
      expect(other.result.findings).toEqual(one.result.findings);
    }
    expect(one.checkers).toEqual([1]);
    // 131 files: a new checker before the 51st and the 101st (files), after 50 checked (heap).
    expect(everyFifty.checkers).toEqual([3]);
    expect(byHeap.checkers).toEqual([3]);
    expect(byHeap.renewals.map((renewal) => renewal.files)).toEqual([50, 50]);
    // The fake heap rises at every reading, so only the share is checked: at or above the trigger.
    expect(byHeap.renewals[0]?.limitBytes).toBe(LIMIT);
    expect(byHeap.renewals[0]?.usedBytes).toBeGreaterThanOrEqual(0.5 * LIMIT);
    expect(auto.checkers).toEqual([3]);
  });

  it("measures a new checker from its own first file, through the engine's loop", () => {
    // The first checker starts at 30% and reaches 80% in 50 files. The heap then drops to 60%,
    // above where the first started, and the new checker adds 10% over the next 50 files.
    const guarded = run({ kind: "heap", share: 0.5 }, scriptedHeap([0.3, 0.8, 0.6, 0.7]));
    expect(guarded.renewals.map((renewal) => renewal.files)).toEqual([50]);
    expect(guarded.checkers).toEqual([2]);
    expect(guarded.result.findings).toEqual(run({ kind: "one" }).result.findings);
  });

  it("does not renew while the heap is below its share", () => {
    expect(run({ kind: "heap", share: 0.7 }, fakeHeap(0.5 * LIMIT)).renewals).toEqual([]);
  });

  it("never renews on files whose results come from the cache", () => {
    const cache = emptyCache();
    run({ kind: "one" }, undefined, cache);
    const again = run({ kind: "heap", share: 0.5 }, fakeHeap(LIMIT), cache);
    expect(again.renewals).toEqual([]);
    expect(again.checkers).toEqual([0]);
  });

  it("without a strategy (the language server) renews only as the plan says", () => {
    expect(run(undefined).checkers).toEqual([1]);
  });
});
