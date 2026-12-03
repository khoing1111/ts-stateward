import { createRequire } from "node:module";
import { createHash, randomBytes } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  rmSync,
  rmdirSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { emptyCache, parseSnapshot, pruneUnused, snapshotChunks } from "./cache.js";
import type { ResultCache } from "./cache.js";
import { cacheEntries, dropLeastRecentlyUsed, limitBytes, markUsed } from "./disk-limits.js";
import { implementationId } from "./implementation.js";
import { openJournal, readJournal, removeJournal } from "./journal.js";
import type { OpenJournal } from "./journal.js";

let version: string | undefined;

/** The stateward version (core's): a new release reads nothing an older one wrote. */
export function statewardVersion(): string {
  if (version === undefined) {
    const read: unknown = createRequire(import.meta.url)("../package.json");
    const field: unknown =
      typeof read === "object" && read !== null ? Reflect.get(read, "version") : undefined;
    version = typeof field === "string" ? field : "unknown";
  }
  return version;
}

/**
 * The results of earlier runs on disk, read and written by the CLI (`stateward check`) and the
 * language server alike: one JSON file per project and implementation in the cache folder, keyed
 * inside by each file's dependency fingerprint and each rule's key, so either may reuse what the
 * other wrote. A missing, unreadable or broken file is an empty cache (a cold run), never "no
 * findings"; it is written to a temporary file in the same folder and renamed over the old one, so
 * a reader (or another writer) never sees half of it: the last whole write wins.
 */

/** Where `stateward check` and the language server keep their cache, unless STATEWARD_CACHE_DIR says otherwise. */
export const CACHE_SUBDIR = path.join("node_modules", ".cache", "stateward");

/** The folder beside the project used when there is neither node_modules nor a user cache folder. */
export const PROJECT_CACHE_DIR = ".stateward-cache";

/** What `defaultCacheDir` reads of the machine: the home folder ("" when unknown) and the platform. */
export type CacheMachine = { readonly home: string; readonly platform: NodeJS.Platform };

function thisMachine(): CacheMachine {
  let home = "";
  try {
    home = homedir();
  } catch {
    // No home folder (a service account): the project's own folder is used.
  }
  return { home, platform: process.platform };
}

/**
 * The user's cache folder of the platform: XDG_CACHE_HOME or ~/.cache on Linux and others,
 * ~/Library/Caches on macOS, LOCALAPPDATA on Windows; undefined when none is known.
 */
export function userCacheDir(
  env: { XDG_CACHE_HOME?: string | undefined; LOCALAPPDATA?: string | undefined },
  machine: CacheMachine = thisMachine(),
): string | undefined {
  const given = (value: string | undefined): string | undefined =>
    value !== undefined && path.isAbsolute(value) ? value : undefined;
  if (machine.platform === "win32") return given(env.LOCALAPPDATA);
  if (machine.home === "") return given(env.XDG_CACHE_HOME);
  if (machine.platform === "darwin") return path.join(machine.home, "Library", "Caches");
  return given(env.XDG_CACHE_HOME) ?? path.join(machine.home, ".cache");
}

/**
 * The cache folder for a project: STATEWARD_CACHE_DIR; else node_modules/.cache/stateward when
 * node_modules exists; else a folder of the user's cache folder named after the project's path
 * (an app checked before its packages are installed, user trial 1.0.2); else
 * `.stateward-cache` in the project.
 */
export function defaultCacheDir(
  project: string,
  env: {
    STATEWARD_CACHE_DIR?: string | undefined;
    XDG_CACHE_HOME?: string | undefined;
    LOCALAPPDATA?: string | undefined;
  },
  machine: CacheMachine = thisMachine(),
): string {
  const override = env.STATEWARD_CACHE_DIR;
  if (override !== undefined && override !== "") return path.resolve(project, override);
  if (existsSync(path.join(project, "node_modules"))) return path.join(project, CACHE_SUBDIR);
  const user = userCacheDir(env, machine);
  if (user === undefined) return path.join(project, PROJECT_CACHE_DIR);
  const resolved = path.resolve(project);
  const key = createHash("sha256").update(resolved).digest("hex").slice(0, 16);
  const name = path.basename(resolved).replace(/[^\w.-]/g, "_") || "project";
  return path.join(user, "stateward", "results", `${name}-${key}`);
}

/** The results cache's size limit unless STATEWARD_CACHE_MAX_MB sets another. */
export const RESULTS_CACHE_DEFAULT_MB = 200;

/** The size limit of a results cache folder in bytes: STATEWARD_CACHE_MAX_MB, else 200 MB. */
export function resultsCacheLimit(env: { STATEWARD_CACHE_MAX_MB?: string | undefined }): number {
  return limitBytes(env.STATEWARD_CACHE_MAX_MB, RESULTS_CACHE_DEFAULT_MB);
}

/** A results file of the folder: one per project (`check-<key>.json`). */
const RESULTS_FILE = /^check-[0-9a-f]+\.json$/;

/** A journal a check keeps beside its results file (journal.ts). */
const JOURNAL_FILE = /^check-[0-9a-f]+\.journal$/;

/** A temporary file a writer left (it died between writing and renaming). */
const TEMPORARY_FILE = /^check-[0-9a-f]+\.json\..*\.tmp$/;

/** Error codes of a rename that Windows refuses while another process has the target open. */
const BUSY_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);

/** Waits in the pauses between rename tries (10, 20, 40, 80 ms). */
const RENAME_WAITS_MS = [10, 20, 40, 80];

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Renames, trying again after a short wait while the target is busy (EPERM, EBUSY, EACCES); other errors throw at once. */
function renameWithRetry(
  rename: (from: string, to: string) => void,
  from: string,
  to: string,
  wait: (ms: number) => void,
): void {
  for (let attempt = 0; ; attempt += 1) {
    try {
      rename(from, to);
      return;
    } catch (error) {
      const code: unknown = error instanceof Error ? Reflect.get(error, "code") : undefined;
      const pause = RENAME_WAITS_MS[attempt];
      if (pause === undefined || typeof code !== "string" || !BUSY_CODES.has(code)) throw error;
      wait(pause);
    }
  }
}

/**
 * What a save did. `over-limit`: the run's own results were written whole although they pass the
 * folder's limit (`bytes` against `limit`); only older results, and other projects' files, are
 * dropped for the limit, never what the run wrote or used.
 */
export type SaveOutcome =
  | { readonly kind: "unchanged" }
  | { readonly kind: "saved" }
  | { readonly kind: "over-limit"; readonly bytes: number; readonly limit: number }
  | { readonly kind: "failed"; readonly error: Error };

export type DiskCache = {
  readonly cache: ResultCache;
  /**
   * Writes the cache if it changed since it was read or last saved; a failure is returned, not
   * thrown. Once written, the journal (`keepProgress`) is folded in and removed.
   */
  save(): SaveOutcome;
  /**
   * Appends each file's results to the journal beside the cache as the check finishes them
   * (journal.ts), so a run that dies keeps them for the next. A failure to open is thrown; a
   * failure to write later ends the journal and is given to `onError`.
   */
  keepProgress(onError: (error: Error) => void): void;
  /** The journal's path (`journalPath`). */
  readonly journal: string;
};

/** The journal of the results file `file`. */
export function journalPath(file: string): string {
  return file.replace(/\.json$/, ".journal");
}

/**
 * Opens the cache of `project` (an absolute folder) in `dir`. A cache written by other code (another
 * stateward version, or another build of core or of a plugin the config loads: `implementationId`)
 * is not read: a rule's helper may have changed, so its findings may have. Each implementation has
 * its own file, so two that check one project (the CLI, and an editor's server bundled with another
 * build of core) do not replace each other's results; the folder's limit drops the one unused longest.
 */
export function openDiskCache(
  dir: string,
  project: string,
  configFile: string,
  /** The folder's size limit in bytes (`resultsCacheLimit`); applied after each save. */
  limit = resultsCacheLimit({}),
  /**
   * The implementation id of the code that runs the rules: by default `implementationId`, computed
   * once per process; the language server, which loads a changed config again, computes it anew.
   */
  implementation = implementationId(configFile),
  /** Replaced by tests only: the rename and the wait between tries. */
  io: { rename?: (from: string, to: string) => void; wait?: (ms: number) => void } = {},
): DiskCache {
  const key = createHash("sha1").update(`${project}\n${implementation}`).digest("hex").slice(0, 16);
  const file = path.join(dir, `check-${key}.json`);
  const version = statewardVersion();
  const cache = readCache(file, { version, implementation, project });
  const owner = { version, implementation, project };
  const journal = journalPath(file);
  // What a run that did not finish left: newer than the file, so it wins.
  const left = readJournal(journal, owner);
  for (const [name, entry] of left?.entries ?? []) cache.files.set(name, entry);
  if (left !== undefined && left.entries.size > 0) cache.changed = true;
  /** Whether this cache owns the journal: it read one, or keeps one. */
  let journaled = left !== undefined;
  let open: OpenJournal | undefined;
  // Used now: when the folder is over its limit, the files used longest ago go first.
  if (cache.files.size > 0) markUsed(file);
  const head = JSON.stringify({ stateward: version, implementation, project });
  const write = (to: string): number =>
    writeWhole(to, `${head.slice(0, -1)},"snapshot":`, snapshotChunks(cache), "}");
  /** The journal's results are in the file now (or were never more than it holds): it goes. */
  const settle = (): void => {
    open?.close();
    open = undefined;
    if (journaled) removeJournal(journal);
    journaled = false;
  };
  return {
    cache,
    journal,
    keepProgress(onError) {
      mkdirSync(dir, { recursive: true });
      open?.close();
      open = openJournal(journal, owner, cache, onError);
      journaled = true;
    },
    save() {
      if (!cache.changed) {
        settle();
        return { kind: "unchanged" };
      }
      const temporary = `${file}.${String(process.pid)}.${randomBytes(4).toString("hex")}.tmp`;
      try {
        mkdirSync(dir, { recursive: true });
        pruneUnused(cache);
        let bytes = write(temporary);
        // Over the limit: the results of rules no longer run go before any of this run's.
        if (bytes > limit && pruneUnused(cache, 1)) bytes = write(temporary);
        renameWithRetry(io.rename ?? renameSync, temporary, file, io.wait ?? sleep);
        // Saved: a later save (after fixes were tried) writes only what changes after this one.
        cache.changed = false;
        settle();
        pruneResults(dir, file, version, limit);
        return bytes > limit ? { kind: "over-limit", bytes, limit } : { kind: "saved" };
      } catch (error) {
        rmSync(temporary, { force: true });
        return { kind: "failed", error: error instanceof Error ? error : new Error(String(error)) };
      }
    },
  };
}

/**
 * Writes `head`, the chunks and `tail` to `file`, one chunk at a time, so no string holds the
 * whole text, and returns its size in bytes. Every file's results are written: the folder's limit
 * never drops what a run checked, which would check it again on every run.
 */
function writeWhole(file: string, head: string, chunks: Iterable<string>, tail: string): number {
  const fd = openSync(file, "w");
  try {
    let bytes = writeSync(fd, head);
    for (const chunk of chunks) bytes += writeSync(fd, chunk);
    return bytes + writeSync(fd, tail);
  } finally {
    closeSync(fd);
  }
}

type Written = { version: string; implementation: string; project: string };

function readCache(file: string, expected: Written): ResultCache {
  // Another version's file is not parsed: it may be large, and it is never used.
  if (writtenBy(file) !== expected.version) return emptyCache();
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    // Missing, unreadable, not JSON, or more than one string can hold: a cold run.
    return emptyCache();
  }
  if (typeof parsed !== "object" || parsed === null) return emptyCache();
  if (
    Reflect.get(parsed, "stateward") !== expected.version ||
    Reflect.get(parsed, "implementation") !== expected.implementation ||
    Reflect.get(parsed, "project") !== expected.project
  ) {
    return emptyCache();
  }
  return parseSnapshot(Reflect.get(parsed, "snapshot"));
}

/** The stateward version a results file was written by, read from its first bytes; undefined if unreadable. */
function writtenBy(file: string): string | undefined {
  let fd: number | undefined;
  try {
    fd = openSync(file, "r");
    const head = Buffer.alloc(200);
    const read = readSync(fd, head, 0, head.length, 0);
    // `save` writes `{"stateward":"<version>",…` first.
    return /^\{"stateward":"([^"]*)"/.exec(head.subarray(0, read).toString("utf8"))?.[1];
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/**
 * After saving `file`: the results files another stateward version wrote go (no version reads
 * another's; a shared STATEWARD_CACHE_DIR holds other projects'), then the folder is brought under
 * `limit` by dropping the files used longest ago, never `file`. A failure only leaves it larger.
 */
function pruneResults(dir: string, file: string, version: string, limit: number): void {
  const entries = cacheEntries(dir, (name) => RESULTS_FILE.test(name)).filter(
    (entry) => path.dirname(entry.file) === dir,
  );
  const current = entries.filter((entry) => {
    if (entry.file === file) return true;
    const by = writtenBy(entry.file);
    if (by === undefined || by === version) return true;
    try {
      unlinkSync(entry.file);
      return false;
    } catch {
      return true;
    }
  });
  dropLeastRecentlyUsed(current, limit, new Set([file]));
}

/** What a results cache folder holds: its files (one per project) and their bytes. */
export type ResultsCacheStats = {
  readonly dir: string;
  readonly files: number;
  readonly bytes: number;
  readonly limit: number;
};

function resultsFiles(dir: string): { file: string; bytes: number }[] {
  return cacheEntries(
    dir,
    (name) => RESULTS_FILE.test(name) || TEMPORARY_FILE.test(name) || JOURNAL_FILE.test(name),
  ).filter((entry) => path.dirname(entry.file) === dir);
}

export function resultsCacheStats(dir: string, limit: number): ResultsCacheStats {
  const files = resultsFiles(dir).filter((entry) => entry.file.endsWith(".json"));
  return {
    dir,
    files: files.length,
    bytes: files.reduce((sum, entry) => sum + entry.bytes, 0),
    limit,
  };
}

/**
 * Removes the results files of the folder (every project's, and temporary files a writer left),
 * then the folder if that left it empty. Anything else in it stays.
 */
export function cleanResultsCache(dir: string, limit: number): ResultsCacheStats {
  const before = resultsCacheStats(dir, limit);
  for (const entry of resultsFiles(dir)) {
    try {
      unlinkSync(entry.file);
    } catch {
      // Removed meanwhile by another process.
    }
  }
  try {
    if (readdirSync(dir).length === 0) rmdirSync(dir);
  } catch {
    // Missing already, or not empty: it stays.
  }
  return before;
}
