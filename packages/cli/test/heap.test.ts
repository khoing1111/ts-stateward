import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MIN_MAX_MEMORY } from "@stateward/core/internal";
import { describe, expect, it } from "vitest";
import {
  commandOf,
  followsConfig,
  heapTarget,
  isOutOfMemory,
  LIMIT_CHOICE_ENV,
  maxMemoryArg,
  NO_RESPAWN_ENV,
  EARLIER_RUNS_ENV,
  earlierRuns,
  earlierRunsValue,
  outOfMemoryMessage,
  planHeap,
  RESPAWNED_ENV,
  retryLimit,
  usableMemory,
  retryMessage,
  restartsAsked,
  restartsValue,
  runWithHeap,
  usableMaxMemory,
  watchedRun,
} from "../src/heap.js";
import type { ChildEnd, EarlierRuns } from "../src/heap.js";
import { parseArgs } from "../src/args.js";
import { main } from "../src/main.js";

const GB = 1024 * 1024 * 1024;
const MB = 1024 * 1024;
const cli = fileURLToPath(new URL("../dist/bin.js", import.meta.url));
const example = fileURLToPath(new URL("../../../examples/basic", import.meta.url));

describe("planHeap", () => {
  const node22 = {
    env: {},
    execArgv: [],
    heapLimit: 2096 * MB,
    totalMemory: 16 * GB,
    requested: undefined,
  };

  it("asks for 4 GB when Node's default is 2 GB on a 16 GB machine", () => {
    expect(planHeap(node22)).toEqual({ kind: "respawn", limitMb: 4096, chosenBy: "stateward" });
  });

  it("asks for three quarters of a small machine's memory", () => {
    expect(heapTarget(4 * GB)).toBe(3072);
    expect(planHeap({ ...node22, totalMemory: 4 * GB })).toEqual({
      kind: "respawn",
      limitMb: 3072,
      chosenBy: "stateward",
    });
  });

  it("keeps a limit that is already large enough, in a watched process", () => {
    // Node 22 on a 16 GB machine gives about 8 GB by default: kept, and still watched, so running
    // out of memory resumes once and ends with "did not finish" instead of V8's crash report.
    expect(planHeap({ ...node22, heapLimit: 8240 * MB, totalMemory: 16 * GB })).toEqual({
      kind: "respawn",
      limitMb: 8240,
      chosenBy: "stateward",
    });
    expect(planHeap({ ...node22, heapLimit: 1600 * MB, totalMemory: 2 * GB })).toEqual({
      kind: "respawn",
      limitMb: 1600,
      chosenBy: "stateward",
    });
  });

  it("keeps a limit someone set, even a small one, in a watched process", () => {
    const user = { kind: "respawn", limitMb: 1024, chosenBy: "user" };
    const set = {
      ...node22,
      env: { NODE_OPTIONS: "--enable-source-maps --max-old-space-size=1024" },
    };
    expect(planHeap(set)).toEqual(user);
    expect(planHeap({ ...node22, env: { NODE_OPTIONS: "--max_old_space_size=1024" } })).toEqual(
      user,
    );
    expect(planHeap({ ...node22, execArgv: ["--max-old-space-size=1024"] })).toEqual(user);
    // Node's command line wins over NODE_OPTIONS, as in node.
    expect(
      planHeap({
        ...set,
        env: { NODE_OPTIONS: "--max-old-space-size=2048" },
        execArgv: ["--max-old-space-size=1024"],
      }),
    ).toEqual(user);
    // A flag without a value it can read: left as it is, in this process.
    expect(planHeap({ ...node22, execArgv: ["--max-old-space-size"] })).toEqual({
      kind: "run-here",
    });
  });

  it("never starts a third process, and can be turned off", () => {
    expect(planHeap({ ...node22, env: { [RESPAWNED_ENV]: "4096" } })).toEqual({ kind: "run-here" });
    expect(planHeap({ ...node22, env: { [NO_RESPAWN_ENV]: "1" } })).toEqual({ kind: "run-here" });
  });

  it("follows --max-memory over every other setting", () => {
    const set = { ...node22, env: { NODE_OPTIONS: "--max-old-space-size=1024" }, requested: 6144 };
    const user = { kind: "respawn", limitMb: 6144, chosenBy: "user" };
    expect(planHeap(set)).toEqual(user);
    expect(planHeap({ ...set, heapLimit: 8192 * MB })).toEqual(user);
    expect(planHeap({ ...set, env: { [RESPAWNED_ENV]: "6144" } })).toEqual({ kind: "run-here" });
    expect(planHeap({ ...set, env: { [NO_RESPAWN_ENV]: "1" } })).toEqual({ kind: "run-here" });
  });

  it("reads --max-memory as args.ts accepts it", () => {
    expect(maxMemoryArg(["check", "--max-memory", "6144"], usableMaxMemory)).toBe(6144);
    expect(maxMemoryArg(["check", "--max-memory", "100"], usableMaxMemory)).toBeUndefined();
    expect(maxMemoryArg(["check", "--max-memory", "6g"], usableMaxMemory)).toBeUndefined();
    expect(maxMemoryArg(["check"], usableMaxMemory)).toBeUndefined();
    expect(usableMaxMemory(MIN_MAX_MEMORY)).toBe(true);
    expect(usableMaxMemory(MIN_MAX_MEMORY - 1)).toBe(false);
  });
});

describe("followsConfig", () => {
  const none = { env: {}, execArgv: [], maxMemory: 6144, flagGiven: false };

  it("runs again for the config's maxMemory, also after stateward chose a limit itself", () => {
    expect(followsConfig(none)).toBe(true);
    expect(
      followsConfig({
        ...none,
        env: { [RESPAWNED_ENV]: "4096" },
        execArgv: ["--max-old-space-size=4096"],
      }),
    ).toBe(true);
  });

  it("not when it already runs with it, or something else set the limit", () => {
    expect(followsConfig({ ...none, env: { [RESPAWNED_ENV]: "6144" } })).toBe(false);
    expect(followsConfig({ ...none, flagGiven: true })).toBe(false);
    expect(followsConfig({ ...none, env: { NODE_OPTIONS: "--max-old-space-size=2048" } })).toBe(
      false,
    );
    expect(followsConfig({ ...none, execArgv: ["--max-old-space-size=2048"] })).toBe(false);
    // The second process, started with the limit NODE_OPTIONS set: that limit still wins.
    expect(
      followsConfig({
        ...none,
        env: {
          NODE_OPTIONS: "--max-old-space-size=2048",
          [RESPAWNED_ENV]: "2048",
          [LIMIT_CHOICE_ENV]: "user",
        },
      }),
    ).toBe(false);
    expect(followsConfig({ ...none, env: { [NO_RESPAWN_ENV]: "1" } })).toBe(false);
  });
});

describe("the out-of-memory messages", () => {
  const saved = { finished: 4210, inProgress: "src/hub.ts" };

  it("say the limit, what was saved, and the settings that raise the limit", () => {
    expect(outOfMemoryMessage(4096, "check", saved)).toBe(
      "stateward did not finish: it ran out of memory (the limit was 4096 MB) while checking src/hub.ts.\n" +
        "The results of 4,210 files were saved; the next run starts from them.\n" +
        "Raise the limit: `stateward check --max-memory 6144`, or `maxMemory: 6144` in the config (docs/user/ci.md, Big projects)\n",
    );
    expect(outOfMemoryMessage(6144, "baseline")).toBe(
      "stateward did not finish: it ran out of memory (the limit was 6144 MB).\n" +
        "Raise the limit: `maxMemory: 9216` in the config (docs/user/ci.md, Big projects)\n",
    );
    expect(retryMessage(4096, 6144, saved)).toBe(
      "stateward ran out of memory (the limit was 4096 MB) while checking src/hub.ts; the results of 4,210 files were saved. Starting once more from them, with a limit of 6144 MB\n",
    );
    expect(retryMessage(2048, 2048, { finished: 1, inProgress: undefined })).toBe(
      "stateward ran out of memory (the limit was 2048 MB); the results of 1 file were saved. Starting once more from them\n",
    );
    expect(retryMessage(2048, 2048, undefined)).toBe(
      "stateward ran out of memory (the limit was 2048 MB). Starting once more\n",
    );
  });

  it("names the command that was run", () => {
    expect(commandOf(["baseline", "--prune"])).toBe("baseline");
    expect(commandOf(["--cwd", "app"])).toBe("check");
    expect(commandOf([])).toBe("check");
  });

  it("is only for a process that died of a full heap", () => {
    const aborted = { kind: "exited", code: null, signal: "SIGABRT" } as const;
    const report =
      "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory";
    expect(isOutOfMemory(aborted, report)).toBe(true);
    expect(isOutOfMemory({ kind: "exited", code: 134, signal: null }, report)).toBe(true);
    expect(isOutOfMemory(aborted, "Assertion failed")).toBe(false);
    expect(isOutOfMemory({ kind: "exited", code: 0, signal: null }, report)).toBe(false);
    expect(isOutOfMemory({ kind: "not-started" }, report)).toBe(false);
  });
});

describe("a watched run that runs out of memory", () => {
  const FULL = "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory";
  type Ended = { end: ChildEnd; held: string; errorTail: string };
  const outOfMemory: Ended = {
    end: { kind: "exited", code: 134, signal: null },
    held: FULL,
    errorTail: FULL,
  };
  const exited = (code: number): Ended & { end: { kind: "exited" } } => ({
    end: { kind: "exited", code, signal: null },
    held: "",
    errorTail: "",
  });

  /** Runs `watchedRun` over the given ends, one per start; the limits it started with and its output. */
  async function watch(
    ends: readonly Ended[],
    chosenBy: "user" | "stateward" = "stateward",
    /** The files the journal holds after the process that ended n-th (1-based); 10 more each by default. */
    savedAfter: (processes: number) => number = (processes) => processes * 10,
    restarts = 4,
  ) {
    const limits: number[] = [];
    const earlier: EarlierRuns[] = [];
    let clock = 0;
    let printed = "";
    const result = await watchedRun({
      limitMb: 4096,
      chosenBy,
      totalMemory: 16 * GB,
      command: "check",
      start: (limit, before) => {
        const next = ends[limits.length];
        limits.push(limit);
        earlier.push(before);
        // Each process takes 1,000 ms on this clock.
        clock += 1000;
        if (next === undefined) throw new Error("started more often than expected");
        return Promise.resolve(next);
      },
      saved: () => Promise.resolve({ finished: savedAfter(limits.length), inProgress: "src/a.ts" }),
      stderr: (text) => (printed += text),
      restarts: () => Promise.resolve(restarts),
      now: () => clock,
    });
    return { result, limits, earlier, printed };
  }

  it("starts once more from what was saved, with a higher limit the user did not set", async () => {
    const { result, limits, printed } = await watch([outOfMemory, exited(1)]);
    expect(result).toEqual({ kind: "ended", end: exited(1).end, held: "" });
    expect(limits).toEqual([4096, 6144]);
    expect(printed).toBe(retryMessage(4096, 6144, { finished: 10, inProgress: "src/a.ts" }));
  });

  it("keeps the limit the user set", async () => {
    const { limits } = await watch([outOfMemory, exited(0)], "user");
    expect(limits).toEqual([4096, 4096]);
  });

  it("does not finish when a restart saves no new file, and says what was saved", async () => {
    // 10 files after the first process, 10 again after the second.
    const { result, limits, printed } = await watch(
      [outOfMemory, outOfMemory],
      "stateward",
      () => 10,
    );
    expect(result).toEqual({ kind: "did-not-finish" });
    expect(limits).toEqual([4096, 6144]);
    expect(printed).toBe(
      retryMessage(4096, 6144, { finished: 10, inProgress: "src/a.ts" }) +
        outOfMemoryMessage(6144, "check", { finished: 10, inProgress: "src/a.ts" }),
    );
  });

  it("starts again while each process saves more files than the one before", async () => {
    const { result, limits, printed } = await watch([
      outOfMemory,
      outOfMemory,
      outOfMemory,
      exited(0),
    ]);
    expect(result).toEqual({ kind: "ended", end: exited(0).end, held: "" });
    expect(limits).toHaveLength(4);
    expect(printed.match(/Starting once more/g)).toHaveLength(3);
  });

  it("starts at most 5 processes in all, then says it did not finish", async () => {
    const { result, limits, printed } = await watch(Array.from({ length: 5 }, () => outOfMemory));
    expect(result).toEqual({ kind: "did-not-finish" });
    expect(limits).toHaveLength(5);
    expect(printed.match(/Starting once more/g)).toHaveLength(4);
    expect(printed).toContain(
      outOfMemoryMessage(limits[4] ?? 0, "check", { finished: 50, inProgress: "src/a.ts" }),
    );
  });

  it("starts the processes --restarts allows: none more with 0, two more with 2", async () => {
    const none = await watch([outOfMemory], "stateward", undefined, 0);
    expect(none.result).toEqual({ kind: "did-not-finish" });
    expect(none.limits).toEqual([4096]);
    expect(none.printed).toBe(
      outOfMemoryMessage(4096, "check", { finished: 10, inProgress: "src/a.ts" }),
    );
    const two = await watch(
      Array.from({ length: 3 }, () => outOfMemory),
      "stateward",
      undefined,
      2,
    );
    expect(two.result).toEqual({ kind: "did-not-finish" });
    expect(two.limits).toHaveLength(3);
  });

  it("reads --restarts and STATEWARD_RESTARTS before the check does", () => {
    expect(restartsValue("0")).toBe(0);
    expect(restartsValue("9")).toBe(9);
    expect(restartsValue("10")).toBeUndefined();
    expect(restartsValue("x")).toBeUndefined();
    expect(restartsAsked(["check", "--restarts", "2"], { STATEWARD_RESTARTS: "7" })).toBe(2);
    expect(restartsAsked(["check"], { STATEWARD_RESTARTS: "7" })).toBe(7);
    expect(restartsAsked(["check"], {})).toBeUndefined();
    expect(restartsAsked(["check", "--restarts", "abc"], {})).toBeUndefined();
  });

  it("tells each process how many ran out of memory before it and for how long", async () => {
    const { earlier } = await watch([outOfMemory, outOfMemory, exited(0)]);
    expect(earlier).toEqual([
      { count: 0, ms: 0 },
      { count: 1, ms: 1000 },
      { count: 2, ms: 2000 },
    ]);
    expect(earlierRuns({ [EARLIER_RUNS_ENV]: earlierRunsValue({ count: 2, ms: 2000 }) })).toEqual({
      count: 2,
      ms: 2000,
    });
    expect(earlierRunsValue({ count: 0, ms: 0 })).toBeUndefined();
    expect(earlierRuns({})).toEqual({ count: 0, ms: 0 });
  });

  it("starts only once when the run ends otherwise", async () => {
    const { result, limits, printed } = await watch([exited(2)]);
    expect(result).toEqual({ kind: "ended", end: exited(2).end, held: "" });
    expect(limits).toEqual([4096]);
    expect(printed).toBe("");
  });

  it("raises the limit only as far as the machine has room", () => {
    expect(retryLimit(4096, "stateward", 16 * GB)).toBe(6144);
    expect(retryLimit(4096, "stateward", 6 * GB)).toBe(4608);
    expect(retryLimit(3072, "stateward", 4 * GB)).toBe(3072);
    expect(retryLimit(4096, "user", 64 * GB)).toBe(4096);
  });

  it("plans from a container's memory limit when it is below the machine's", () => {
    expect(usableMemory(16 * GB, 2 * GB)).toBe(2 * GB);
    // No limit: Node gives 0, undefined, or a value at or above the machine's memory.
    expect(usableMemory(16 * GB, 0)).toBe(16 * GB);
    expect(usableMemory(16 * GB, undefined)).toBe(16 * GB);
    expect(usableMemory(16 * GB, 2 ** 62)).toBe(16 * GB);
    // In a 4 GB container on a 64 GB machine, the retry stays within the container.
    expect(retryLimit(3072, "stateward", usableMemory(64 * GB, 4 * GB))).toBe(3072);
  });
});

describe("stateward in a second process", { timeout: 60_000 }, () => {
  it("recognises a full heap and holds V8's crash report back", async () => {
    let passed = "";
    const { end, held, errorTail } = await runWithHeap({
      script: cli,
      args: ["check", "--no-cache", "--cwd", example],
      execArgv: [],
      env: process.env,
      limitMb: 24,
      chosenBy: "user",
      stderr: (text) => {
        passed += text;
      },
      forwardSignals: false,
    });
    expect(isOutOfMemory(end, errorTail)).toBe(true);
    expect(held).toContain("heap out of memory");
    expect(passed).not.toContain("Last few GCs");
  });

  it("does not finish when the started process runs out of memory twice", async () => {
    let printed = "";
    const start = (limitMb: number) =>
      runWithHeap({
        script: cli,
        args: ["check", "--no-cache", "--cwd", example],
        execArgv: [],
        env: process.env,
        limitMb,
        chosenBy: "user",
        stderr: () => undefined,
        forwardSignals: false,
      });
    const result = await watchedRun({
      limitMb: 24,
      chosenBy: "user",
      totalMemory: 16 * GB,
      command: "check",
      start,
      saved: () => Promise.resolve(undefined),
      restarts: () => Promise.resolve(4),
      stderr: (text) => (printed += text),
    });
    expect(result).toEqual({ kind: "did-not-finish" });
    expect(printed).toBe(
      "stateward ran out of memory (the limit was 24 MB). Starting once more\n" +
        outOfMemoryMessage(24, "check"),
    );
  });

  it("passes the output and the exit code through", () => {
    const unset = new Set([RESPAWNED_ENV, NO_RESPAWN_ENV, "NODE_OPTIONS"]);
    const env = {
      ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !unset.has(name))),
      NO_COLOR: "1",
    };
    const args = [cli, "check", "--no-cache", "--cwd", example];
    const respawned = spawnSync(process.execPath, args, { encoding: "utf8", env });
    const here = spawnSync(process.execPath, args, {
      encoding: "utf8",
      env: { ...env, [NO_RESPAWN_ENV]: "1" },
    });
    expect(respawned.status).toBe(1);
    expect(respawned.status).toBe(here.status);
    const withoutTime = (text: string): string => text.replace(/\(\d+(\.\d+)? m?s\)/, "");
    expect(withoutTime(respawned.stdout)).toBe(withoutTime(here.stdout));
    expect(respawned.stderr).toBe(here.stderr);
  });
});

describe("--max-memory and maxMemory", { timeout: 60_000 }, () => {
  it("checks the value and where it applies", () => {
    expect(parseArgs(["check", "--max-memory", "6144"]).ok).toBe(true);
    expect(parseArgs(["baseline", "--max-memory", "6144"]).ok).toBe(true);
    expect(parseArgs(["check", "--max-memory", "100"])).toEqual({
      ok: false,
      errors: ['--max-memory must be a whole number of MB, at least 512 (like 6144), not "100"'],
    });
    expect(parseArgs(["init", "--max-memory", "6144"])).toEqual({
      ok: false,
      errors: [
        "--max-memory only applies to check, baseline, coverage, plan, next, deps, guarantees",
      ],
    });
  });

  it("runs the command again with the config's maxMemory and ends with its exit code", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "stateward-heap-"));
    try {
      writeFileSync(
        path.join(dir, "stateward.config.mjs"),
        "export default { preset: 'recommended', plugins: [], maxMemory: 6144 };\n",
      );
      writeFileSync(path.join(dir, "tsconfig.json"), '{ "include": ["*.ts"] }\n');
      writeFileSync(path.join(dir, "a.ts"), "export const a = 1;\n");
      const asked: number[] = [];
      let stdout = "";
      const env = {
        cwd: dir,
        stdout: (text: string) => (stdout += text),
        stderr: () => undefined,
        color: false,
      };
      const restarted = await main(["check"], {
        ...env,
        restartWithMemory: (limitMb) => {
          asked.push(limitMb);
          return Promise.resolve(1);
        },
      });
      expect(asked).toEqual([6144]);
      expect(restarted).toBe(1);
      expect(stdout).toBe("");
      // Already running with it: the command runs here.
      const here = await main(["check"], {
        ...env,
        restartWithMemory: () => Promise.resolve(undefined),
      });
      expect(here).toBe(0);
      expect(stdout).toContain("No rules are on");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("says when a budget above this process's heap limit is lowered to it", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "stateward-heap-"));
    try {
      // More than any heap: this process keeps its limit (as `STATEWARD_NO_RESPAWN=1` would).
      writeFileSync(
        path.join(dir, "stateward.config.mjs"),
        "export default { preset: 'recommended', plugins: [], maxMemory: 4194304 };\n",
      );
      writeFileSync(path.join(dir, "tsconfig.json"), '{ "include": ["*.ts"] }\n');
      writeFileSync(path.join(dir, "a.ts"), "export const a = 1;\n");
      let stderr = "";
      const code = await main(["check"], {
        cwd: dir,
        stdout: () => undefined,
        stderr: (text) => (stderr += text),
        color: false,
        restartWithMemory: () => Promise.resolve(undefined),
      });
      expect(code).toBe(0);
      expect(stderr).toMatch(
        /stateward: info: memory budget 4,194,304 MB lowered to this process's heap limit, [\d,]+ MB\n/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("refuses a maxMemory that is not a whole number of MB", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "stateward-heap-"));
    try {
      writeFileSync(
        path.join(dir, "stateward.config.mjs"),
        "export default { preset: 'recommended', plugins: [], maxMemory: '6g' };\n",
      );
      let stderr = "";
      const code = await main(["check"], {
        cwd: dir,
        stdout: () => undefined,
        stderr: (text) => (stderr += text),
        color: false,
      });
      expect(code).toBe(2);
      expect(stderr).toContain(
        'maxMemory must be a whole number of MB, at least 512 (like 6144), got "6g"',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("passes the output and the exit code through with --max-memory", () => {
    const args = [cli, "check", "--no-cache", "--max-memory", "1024", "--cwd", example];
    const env = { ...process.env, NO_COLOR: "1" };
    const respawned = spawnSync(process.execPath, args, { encoding: "utf8", env });
    expect(respawned.status).toBe(1);
    expect(respawned.stdout).toContain("3 errors");
  });
});
