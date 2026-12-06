#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import { readFileSync, readSync, rmSync } from "node:fs";
import module from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import v8 from "node:v8";

import {
  DEFAULT_RESTARTS,
  EARLIER_RUNS_ENV,
  RESTARTS_NOTE_ENV,
  STDERR_TTY_ENV,
  mayAsk,
  restartsAsked,
  restartsValue,
  JOURNAL_NOTE_ENV,
  earlierRunsValue,
  commandOf,
  followsConfig,
  maxMemoryArg,
  planHeap,
  runWithHeap,
  usableMaxMemory,
  usableMemory,
  watchedRun,
} from "./heap.js";
import type { LimitChoice, Saved } from "./heap.js";

const args = process.argv.slice(2);
const script = fileURLToPath(import.meta.url);

/** How far the run whose journal path `note` holds got; undefined when it saved nothing. */
async function savedBy(note: string): Promise<Saved | undefined> {
  let journal: string;
  try {
    journal = readFileSync(note, "utf8");
  } catch {
    // The run never opened a journal (`--no-cache`, or it died before the check).
    return undefined;
  }
  const { journalProgress } = await import("@stateward/core/internal");
  const progress = journalProgress(journal);
  const file = progress?.inProgress;
  if (progress === undefined || file === undefined) return progress;
  // Said as the developer can find it: relative to their folder when it is inside it.
  const relative = path.relative(process.cwd(), file);
  const shown =
    relative.startsWith("..") || path.isAbsolute(relative)
      ? file
      : relative.split(path.sep).join("/");
  return { ...progress, inProgress: shown };
}

/** Asks `question` on the error output and reads the answer's line from the terminal. */
function askOnTerminal(question: string): string {
  process.stderr.write(question);
  try {
    const buffer = Buffer.alloc(256);
    return buffer.toString("utf8", 0, readSync(0, buffer, 0, buffer.length, null));
  } catch {
    // Nothing could be read: the answer is the default, to continue.
    return "";
  }
}

/**
 * How many more processes a run that runs out of memory may start: what `--restarts` or
 * `STATEWARD_RESTARTS` say, else what the check noted from the config, else the default.
 */
function restartsAllowed(note: string): Promise<number> {
  const asked = restartsAsked(args, process.env);
  if (asked !== undefined) return Promise.resolve(asked);
  try {
    return Promise.resolve(restartsValue(readFileSync(note, "utf8")) ?? DEFAULT_RESTARTS);
  } catch {
    // The check did not get as far as reading the config.
    return Promise.resolve(DEFAULT_RESTARTS);
  }
}

/**
 * Runs the command in another process with a `limitMb` heap, watched (`watchedRun`), and returns
 * its exit code; undefined when that process could not be started (the command then runs here).
 */
async function runElsewhere(limitMb: number, chosenBy: LimitChoice): Promise<number | undefined> {
  const note = path.join(
    os.tmpdir(),
    `stateward-${String(process.pid)}-${randomBytes(4).toString("hex")}.journal-note`,
  );
  const restartsNote = `${note}.restarts`;
  try {
    const watched = await watchedRun({
      limitMb,
      chosenBy,
      totalMemory: usableMemory(os.totalmem(), process.constrainedMemory()),
      command: commandOf(args),
      start: (limit, earlier) =>
        runWithHeap({
          script,
          args,
          execArgv: process.execArgv,
          env: {
            ...process.env,
            [JOURNAL_NOTE_ENV]: note,
            [RESTARTS_NOTE_ENV]: restartsNote,
            [STDERR_TTY_ENV]: process.stderr.isTTY ? "1" : undefined,
            [EARLIER_RUNS_ENV]: earlierRunsValue(earlier),
          },
          limitMb: limit,
          chosenBy,
          stderr: (text) => process.stderr.write(text),
        }),
      saved: () => savedBy(note),
      restarts: () => restartsAllowed(restartsNote),
      stderr: (text) => process.stderr.write(text),
    });
    if (watched.kind === "not-started") return undefined;
    if (watched.kind === "did-not-finish") return 2;
    const { end, held } = watched;
    process.stderr.write(held);
    if (end.signal !== null) {
      // Ended by a signal (Ctrl-C): end the same way, so the shell sees what happened.
      process.kill(process.pid, end.signal);
      return 128 + os.constants.signals[end.signal];
    }
    return end.code ?? 1;
  } finally {
    rmSync(note, { force: true });
    rmSync(restartsNote, { force: true });
  }
}

const requested = maxMemoryArg(args, usableMaxMemory);
const plan = planHeap({
  env: process.env,
  execArgv: process.execArgv,
  heapLimit: v8.getHeapStatistics().heap_size_limit,
  totalMemory: usableMemory(os.totalmem(), process.constrainedMemory()),
  requested,
});
const exitCode =
  plan.kind === "respawn" ? await runElsewhere(plan.limitMb, plan.chosenBy) : undefined;
if (exitCode === undefined) await runHere();
else process.exitCode = exitCode;

/** The command itself, in this process. */
async function runHere(): Promise<void> {
  // Node's on-disk cache of compiled code (as tsc enables it since TypeScript 5.7): loading
  // TypeScript's 9 MB compiler is a fifth of a run answered from stateward's own cache. Node 20 has
  // no such cache; NODE_DISABLE_COMPILE_CACHE turns it off. Enabled before anything else loads.
  if ("enableCompileCache" in module && typeof module.enableCompileCache === "function") {
    module.enableCompileCache();
  }

  const { defaultCacheDir } = await import("@stateward/core/internal");
  const { main } = await import("./main.js");

  /** The version in this package's package.json, or undefined when it cannot be read. */
  function readVersion(): string | undefined {
    try {
      const manifest: unknown = JSON.parse(
        readFileSync(new URL("../package.json", import.meta.url), "utf8"),
      );
      if (typeof manifest === "object" && manifest !== null && "version" in manifest) {
        return typeof manifest.version === "string" ? manifest.version : undefined;
      }
    } catch {
      // An unreadable package.json only means `--version` cannot say.
    }
    return undefined;
  }

  // Questions only when a person is there to answer them: both ends must be terminals.
  const interactive = process.stdin.isTTY && process.stdout.isTTY;

  process.exitCode = await main(args, {
    cwd: process.cwd(),
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
    color: process.stdout.isTTY && process.env.NO_COLOR === undefined,
    terminal: interactive ? { input: process.stdin, output: process.stdout } : undefined,
    version: readVersion(),
    environment: process.env,
    ask: mayAsk({
      stdinIsTerminal: process.stdin.isTTY,
      stdoutIsTerminal: process.stdout.isTTY,
      stderrIsTerminal: process.stderr.isTTY,
      environment: process.env,
    })
      ? askOnTerminal
      : undefined,
    cacheDir: (project) => defaultCacheDir(project, process.env),
    restartWithMemory: async (limitMb) => {
      const state = { env: process.env, execArgv: process.execArgv };
      if (!followsConfig({ ...state, maxMemory: limitMb, flagGiven: requested !== undefined })) {
        return undefined;
      }
      const code = await runElsewhere(limitMb, "user");
      return code === undefined ? undefined : code === 0 || code === 1 ? code : 2;
    },
  });
}
