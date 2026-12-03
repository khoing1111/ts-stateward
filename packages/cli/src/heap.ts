import { spawn } from "node:child_process";

/**
 * The heap stateward runs with. Node's default heap limit is about 2 GB up to Node 22 whatever the
 * machine has, which a project of a few thousand files can need more than. The command starts
 * itself once more in a second process, with a larger limit when nothing else sets one, or with
 * the limit `NODE_OPTIONS` or node's command line set. That process is watched: when it runs out
 * of memory it is started once more from the results its check saved (`watchedRun`), and a second
 * time ends with a plain message instead of V8's crash report. `--max-memory <MB>` and the
 * config's `maxMemory` set the limit on every system (Windows' `cmd` has no `NODE_OPTIONS=… command`).
 */

/** Set in the environment of the second process to its limit (MB), so it never starts a third. */
export const RESPAWNED_ENV = "STATEWARD_RESPAWNED";
/**
 * Set in the environment of the second process to a file where the check writes the path of its
 * journal (core's journal.ts), so the first can say what was saved when the second ran out of memory.
 */
export const JOURNAL_NOTE_ENV = "STATEWARD_JOURNAL_NOTE";
/** Set beside `RESPAWNED_ENV` to who chose that limit (`LimitChoice`): a user's wins over the config's. */
export const LIMIT_CHOICE_ENV = "STATEWARD_LIMIT_CHOSEN_BY";
/** `STATEWARD_NO_RESPAWN=1` keeps the command in its first process, with Node's own limit. */
export const NO_RESPAWN_ENV = "STATEWARD_NO_RESPAWN";
/** The largest heap stateward asks for by itself (MB). */
export const HEAP_CAP_MB = 4096;
/** The share of the machine's memory stateward asks for at most. */
const MEMORY_SHARE = 0.75;
/** The least limit the out-of-memory message suggests (MB): above any stateward sets itself. */
const SUGGESTED_MB = 6144;

const MB = 1024 * 1024;
const HEAP_FLAG = /--max[-_]old[-_]space[-_]size\b/;
/** The flag with its value, as `NODE_OPTIONS` or node's command line give it. */
const HEAP_VALUE = /--max[-_]old[-_]space[-_]size(?:=|\s+)(\d+)\b/;

/**
 * The memory this process may use, in bytes: the machine's, or a container's or cgroup's limit
 * when one is set below it (`process.constrainedMemory()`). Past a container's limit the kernel
 * ends the process without a message, so the heap stateward asks for is planned from this.
 */
export function usableMemory(totalMemory: number, constrained: number | undefined): number {
  return constrained !== undefined && constrained > 0 && constrained < totalMemory
    ? constrained
    : totalMemory;
}

/** The heap limit stateward asks for on a machine with `totalMemory` bytes (MB). */
export function heapTarget(totalMemory: number): number {
  return Math.min(HEAP_CAP_MB, Math.floor((totalMemory / MB) * MEMORY_SHARE));
}

/** The least `--max-memory` (MB): the same as core's `MIN_MAX_MEMORY`, without loading core. */
const LEAST_MAX_MEMORY = 512;

/** Whether `--max-memory` may be followed before args.ts has checked it (heap.test.ts). */
export function usableMaxMemory(mb: number): boolean {
  return Number.isInteger(mb) && mb >= LEAST_MAX_MEMORY;
}

/** The limit `--max-memory <MB>` asks for; undefined without it or with a value args.ts refuses. */
export function maxMemoryArg(
  args: readonly string[],
  isValid: (mb: number) => boolean,
): number | undefined {
  const at = args.indexOf("--max-memory");
  const value = at === -1 ? undefined : args[at + 1];
  if (value === undefined || !/^\d+$/.test(value)) return undefined;
  const mb = Number(value);
  return isValid(mb) ? mb : undefined;
}

/**
 * Who chose the limit: `user` (`--max-memory`, `maxMemory`, `NODE_OPTIONS` or node's command
 * line), which a retry keeps; `stateward` (the default), which a retry may raise.
 */
export type LimitChoice = "user" | "stateward";

export type HeapPlan =
  | { readonly kind: "run-here" }
  | { readonly kind: "respawn"; readonly limitMb: number; readonly chosenBy: LimitChoice };

type HeapState = {
  env: Readonly<Record<string, string | undefined>>;
  execArgv: readonly string[];
};

function setByNode({ env, execArgv }: HeapState): boolean {
  return HEAP_FLAG.test(env.NODE_OPTIONS ?? "") || execArgv.some((arg) => HEAP_FLAG.test(arg));
}

/** The limit (MB) node's command line or `NODE_OPTIONS` sets; the command line wins, as in node. */
function limitSetByNode({ env, execArgv }: HeapState): number | undefined {
  const given = [...execArgv].reverse().find((arg) => HEAP_VALUE.test(arg));
  const match = HEAP_VALUE.exec(given ?? env.NODE_OPTIONS ?? "");
  const mb = match === null ? undefined : Number(match[1]);
  return mb !== undefined && mb > 0 ? mb : undefined;
}

/**
 * Whether to run in this process or start a second one, watched, with another heap limit: the
 * second can be started once more when it runs out of memory (`retryLimit`). `--max-memory` is
 * always followed. A limit set in `NODE_OPTIONS` or on node's command line is kept, in a second
 * process. Otherwise stateward's own target, when the current limit is below it. Never from the
 * second process; `STATEWARD_NO_RESPAWN=1` turns it all off.
 */
export function planHeap({
  env,
  execArgv,
  heapLimit,
  totalMemory,
  requested,
}: HeapState & {
  /** `v8.getHeapStatistics().heap_size_limit`, bytes. */
  heapLimit: number;
  /** `usableMemory()`, bytes. */
  totalMemory: number;
  /** `--max-memory <MB>`. */
  requested: number | undefined;
}): HeapPlan {
  if (env[NO_RESPAWN_ENV] === "1") return { kind: "run-here" };
  if (requested !== undefined) {
    return env[RESPAWNED_ENV] === String(requested)
      ? { kind: "run-here" }
      : { kind: "respawn", limitMb: requested, chosenBy: "user" };
  }
  if (env[RESPAWNED_ENV] !== undefined) return { kind: "run-here" };
  if (setByNode({ env, execArgv })) {
    const set = limitSetByNode({ env, execArgv });
    return set === undefined
      ? { kind: "run-here" }
      : { kind: "respawn", limitMb: set, chosenBy: "user" };
  }
  const target = heapTarget(totalMemory);
  // A limit Node already gives that is large enough is kept, but the check still runs in a
  // watched process, so running out of memory resumes once instead of ending in V8's crash report.
  const limitMb = Math.max(target, Math.floor(heapLimit / MB));
  return { kind: "respawn", limitMb, chosenBy: "stateward" };
}

/**
 * The limit (MB) of the one more start after running out of memory: the same when the user chose
 * it; else half as much again (rounded up to a GB), as far as three quarters of the machine's memory.
 */
export function retryLimit(limitMb: number, chosenBy: LimitChoice, totalMemory: number): number {
  if (chosenBy === "user") return limitMb;
  const raised = Math.ceil((limitMb * 1.5) / 1024) * 1024;
  const room = Math.floor((totalMemory / MB) * MEMORY_SHARE);
  return Math.max(limitMb, Math.min(raised, room));
}

/**
 * Whether the config's `maxMemory` needs another process: not when `--max-memory`, `NODE_OPTIONS`
 * or node's command line set the limit (they win over the config), not when this process already
 * runs with it, and not when turned off.
 */
export function followsConfig(
  state: HeapState & { maxMemory: number; flagGiven: boolean },
): boolean {
  const { env, maxMemory, flagGiven } = state;
  if (flagGiven || env[NO_RESPAWN_ENV] === "1" || env[RESPAWNED_ENV] === String(maxMemory)) {
    return false;
  }
  // In the second process: the config overrides a limit stateward chose, not one the user set.
  if (env[RESPAWNED_ENV] !== undefined) return env[LIMIT_CHOICE_ENV] !== "user";
  return !setByNode(state);
}

/** How the second process ended. */
export type ChildEnd =
  | {
      readonly kind: "exited";
      readonly code: number | null;
      readonly signal: NodeJS.Signals | null;
    }
  /** It could not be started at all (the command then runs in the first process). */
  | { readonly kind: "not-started" };

/** Where V8's report of a fatal error starts: everything from here on is held back. */
const CRASH_REPORT = /\n?<--- Last few GCs --->|\n?FATAL ERROR:/;
const OUT_OF_MEMORY = /heap out of memory|Allocation failed - process out of memory/;
/** The end of the second process's error output that is kept to recognise the crash (chars). */
const TAIL = 16_384;

/** Whether the second process died because its heap was full. */
export function isOutOfMemory(end: ChildEnd, errorTail: string): boolean {
  if (end.kind !== "exited" || (end.code === 0 && end.signal === null)) return false;
  return OUT_OF_MEMORY.test(errorTail);
}

/** What the run that ran out of memory had saved: files finished, and the file it was on. */
export type Saved = { readonly finished: number; readonly inProgress: string | undefined };

/** Whether the run saved any file's results. */
const savedAny = (saved: Saved | undefined): saved is Saved =>
  saved !== undefined && saved.finished > 0;

const savedText = (saved: Saved): string =>
  `the results of ${saved.finished.toLocaleString("en-US")} ${saved.finished === 1 ? "file were" : "files were"} saved`;

const onFile = (saved: Saved | undefined): string =>
  saved?.inProgress === undefined ? "" : ` while checking ${saved.inProgress}`;

/** What stateward prints when it starts once more after running out of memory. */
export function retryMessage(limitMb: number, nextMb: number, saved: Saved | undefined): string {
  const limit = nextMb === limitMb ? "" : `, with a limit of ${String(nextMb)} MB`;
  const resume = savedAny(saved)
    ? `; ${savedText(saved)}. Starting once more from them`
    : ". Starting once more";
  return `stateward ran out of memory (the limit was ${String(limitMb)} MB)${onFile(saved)}${resume}${limit}\n`;
}

/**
 * What stateward prints when it ran out of memory again: the run did not finish, what was
 * saved for the next run, and the settings that raise the limit. `command` is the command run.
 */
export function outOfMemoryMessage(limitMb: number, command: string, saved?: Saved): string {
  const raised = String(Math.max(SUGGESTED_MB, Math.ceil((limitMb * 1.5) / 1024) * 1024));
  const flag = command === "check" ? `\`stateward check --max-memory ${raised}\`, or ` : "";
  const kept = savedAny(saved)
    ? `${savedText(saved).replace(/^t/, "T")}; the next run starts from them.\n`
    : "";
  return (
    `stateward did not finish: it ran out of memory (the limit was ${String(limitMb)} MB)${onFile(saved)}.\n` +
    kept +
    `Raise the limit: ${flag}\`maxMemory: ${raised}\` in the config (docs/user/ci.md, Big projects)\n`
  );
}

/**
 * Runs `script` with `args` in a second node process with a `limitMb` heap. Standard input and
 * output are shared; error output passes through `stderr`, except V8's crash report, which is
 * held back and returned so the caller can say what happened instead.
 */
export function runWithHeap({
  script,
  args,
  execArgv,
  env,
  limitMb,
  chosenBy,
  stderr,
  forwardSignals = true,
}: {
  script: string;
  args: readonly string[];
  execArgv: readonly string[];
  env: Readonly<Record<string, string | undefined>>;
  limitMb: number;
  chosenBy: LimitChoice;
  stderr: (text: string) => void;
  /** Pass SIGINT, SIGTERM and SIGHUP sent to this process on to the second one. */
  forwardSignals?: boolean;
}): Promise<{ end: ChildEnd; held: string; errorTail: string }> {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [...execArgv, `--max-old-space-size=${String(limitMb)}`, script, ...args],
      {
        stdio: ["inherit", "inherit", "pipe"],
        env: { ...env, [RESPAWNED_ENV]: String(limitMb), [LIMIT_CHOICE_ENV]: chosenBy },
      },
    );
    let held = "";
    let holding = false;
    let errorTail = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      errorTail = (errorTail + chunk).slice(-TAIL);
      if (holding) {
        held += chunk;
        return;
      }
      const at = chunk.search(CRASH_REPORT);
      if (at === -1) {
        stderr(chunk);
        return;
      }
      if (at > 0) stderr(chunk.slice(0, at));
      held = chunk.slice(at);
      holding = true;
    });
    const signals: readonly NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];
    const forward = (signal: NodeJS.Signals): void => {
      child.kill(signal);
    };
    if (forwardSignals) for (const signal of signals) process.on(signal, forward);
    let finished = false;
    const done = (end: ChildEnd): void => {
      if (finished) return;
      finished = true;
      if (forwardSignals) for (const signal of signals) process.off(signal, forward);
      resolve({ end, held, errorTail });
    };
    child.on("error", () => {
      done({ kind: "not-started" });
    });
    child.on("close", (code, signal) => {
      done({ kind: "exited", code, signal });
    });
  });
}

/** How a watched run ended (`watchedRun`). */
export type WatchedEnd =
  /** The second process could not be started at all. */
  | { readonly kind: "not-started" }
  /** It ran out of memory twice; the message is printed, the exit code is 2. */
  | { readonly kind: "did-not-finish" }
  /** It ended otherwise: its exit, and V8's report it held back (`runWithHeap`). */
  | {
      readonly kind: "ended";
      readonly end: Extract<ChildEnd, { kind: "exited" }>;
      readonly held: string;
    };

/**
 * Runs the second process (`start`) and watches it. When it runs out of memory it is started once
 * more, with the limit `retryLimit` gives: the check resumes from what its journal saved
 * (`saved`), so a retry is the same run for the results cache (the first start never wrote it).
 * Out of memory again: "did not finish". A file is never reported unchecked for memory: where the
 * check stops depends on when the collector ran.
 */
export async function watchedRun({
  limitMb,
  chosenBy,
  totalMemory,
  command,
  start,
  saved,
  stderr,
}: {
  limitMb: number;
  chosenBy: LimitChoice;
  /** `usableMemory()`, bytes. */
  totalMemory: number;
  /** The stateward command run (`commandOf`), for the message. */
  command: string;
  start: (limitMb: number) => Promise<{ end: ChildEnd; held: string; errorTail: string }>;
  /** What the journal of the run that just ended holds. */
  saved: () => Promise<Saved | undefined>;
  stderr: (text: string) => void;
}): Promise<WatchedEnd> {
  let limit = limitMb;
  /** What the first start saved, once it ran out of memory. */
  let first: { readonly limit: number; readonly saved: Saved | undefined } | undefined;
  for (;;) {
    const { end, held, errorTail } = await start(limit);
    if (end.kind === "not-started" && first === undefined) return { kind: "not-started" };
    if (end.kind === "exited" && !isOutOfMemory(end, errorTail))
      return { kind: "ended", end, held };
    // Out of memory again, or the second start failed: the run did not finish.
    if (first !== undefined) {
      const progress = end.kind === "exited" ? await saved() : first.saved;
      stderr(outOfMemoryMessage(end.kind === "exited" ? limit : first.limit, command, progress));
      return { kind: "did-not-finish" };
    }
    first = { limit, saved: await saved() };
    limit = retryLimit(limit, chosenBy, totalMemory);
    stderr(retryMessage(first.limit, limit, first.saved));
  }
}

/** The stateward command named in `args`, for the out-of-memory message (`check` by default). */
export function commandOf(args: readonly string[]): string {
  const first = args[0];
  return first !== undefined && /^[a-z][a-z-]*$/.test(first) ? first : "check";
}
