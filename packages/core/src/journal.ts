import { closeSync, existsSync, openSync, readSync, rmSync, writeSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";
import { CACHE_FORMAT, fileSnapshot, parseFileEntry } from "./cache.js";
import type { FileEntry, FileProgress, ResultCache } from "./cache.js";

/**
 * The check's journal: one line per file whose results the run finished, appended as it goes, next
 * to the results cache it belongs to (disk-cache.ts). A run that dies (out of memory) leaves it;
 * the next run that opens the cache folds it in, so it checks again only what was not finished.
 * The cache's own file is written only at the end, never during the check: rewriting a cache of a
 * few hundred MB per batch of files would cost more than the check.
 *
 * Format, one JSON value per line:
 * - first, the head: `{"journal":1,"stateward":…,"implementation":…,"project":…,"format":…}`; a
 *   journal with another head is not read;
 * - `{"started":"<file>"}` when the file phase starts a file;
 * - `{"file":"<file>","entry":{…}}` when its results are final (`fileSnapshot`).
 *
 * Each line is read on its own, field by field: a line that does not parse (the last one, torn by
 * the process dying while it wrote) is left out, and the lines after it still count.
 */

/** Bumped when the lines change. */
const JOURNAL_FORMAT = 1;

/** What a journal belongs to: the cache file's head, and the cache format of its entries. */
export type JournalOwner = {
  readonly version: string;
  readonly implementation: string;
  readonly project: string;
};

function headOf(owner: JournalOwner): string {
  return JSON.stringify({
    journal: JOURNAL_FORMAT,
    stateward: owner.version,
    implementation: owner.implementation,
    project: owner.project,
    format: CACHE_FORMAT,
  });
}

/** Each whole line of `file`, in order, without its newline; a last line with no newline is torn. */
function* linesOf(file: string): Generator<string> {
  let fd: number;
  try {
    fd = openSync(file, "r");
  } catch {
    // No journal: nothing to read.
    return;
  }
  try {
    const decoder = new StringDecoder("utf8");
    const buffer = Buffer.alloc(1024 * 1024);
    let pending = "";
    for (;;) {
      const read = readSync(fd, buffer, 0, buffer.length, null);
      if (read === 0) return;
      pending += decoder.write(buffer.subarray(0, read));
      let end = pending.indexOf("\n");
      while (end !== -1) {
        yield pending.slice(0, end);
        pending = pending.slice(end + 1);
        end = pending.indexOf("\n");
      }
    }
  } finally {
    closeSync(fd);
  }
}

/** A line's JSON value; undefined when it does not parse (a torn line). */
function parsedLine(line: string): unknown {
  try {
    const value: unknown = JSON.parse(line);
    return value;
  } catch {
    return undefined;
  }
}

/** What a journal holds: the results of finished files, and the file the run was on when it ended. */
export type JournalContents = {
  readonly entries: ReadonlyMap<string, FileEntry>;
  /** The last file started and not finished; undefined when the run was between files. */
  readonly inProgress: string | undefined;
};

/**
 * Reads the journal `file` of `owner`'s cache; undefined when there is none, or its head is
 * another's (another version, implementation, project or cache format).
 */
export function readJournal(file: string, owner: JournalOwner): JournalContents | undefined {
  const entries = new Map<string, FileEntry>();
  let inProgress: string | undefined;
  let first = true;
  for (const line of linesOf(file)) {
    if (first) {
      if (line !== headOf(owner)) return undefined;
      first = false;
      continue;
    }
    const value = parsedLine(line);
    if (typeof value !== "object" || value === null) continue;
    const started: unknown = Reflect.get(value, "started");
    if (typeof started === "string") {
      inProgress = started;
      continue;
    }
    const name: unknown = Reflect.get(value, "file");
    const entry = parseFileEntry(Reflect.get(value, "entry"));
    if (typeof name !== "string" || entry === undefined) continue;
    entries.set(name, entry);
    if (inProgress === name) inProgress = undefined;
  }
  return first ? undefined : { entries, inProgress };
}

/**
 * How far the run that wrote the journal `file` got, for a message: the files it finished and the
 * file it was on. Read without its owner (another process asks); undefined when there is none.
 */
export function journalProgress(
  file: string,
): { readonly finished: number; readonly inProgress: string | undefined } | undefined {
  const finished = new Set<string>();
  let inProgress: string | undefined;
  let lines = 0;
  for (const line of linesOf(file)) {
    lines += 1;
    if (lines === 1) continue;
    const value = parsedLine(line);
    if (typeof value !== "object" || value === null) continue;
    const started: unknown = Reflect.get(value, "started");
    const name: unknown = Reflect.get(value, "file");
    if (typeof started === "string") inProgress = started;
    else if (typeof name === "string") {
      finished.add(name);
      if (inProgress === name) inProgress = undefined;
    }
  }
  return lines === 0 ? undefined : { finished: finished.size, inProgress };
}

/** Whether `next` is `before` again: the same fingerprint, the same result objects and reads. */
function unchanged(before: FileEntry | undefined, next: FileEntry): boolean {
  if (before?.fingerprint !== next.fingerprint) return false;
  if (before.rules.size !== next.rules.size || before.reads.size !== next.reads.size) return false;
  for (const [key, result] of next.rules) if (before.rules.get(key) !== result) return false;
  for (const [key, hash] of next.reads) if (before.reads.get(key) !== hash) return false;
  return true;
}

/** An open journal: it appends what `cache.progress` is told, until `close`. */
export type OpenJournal = { close(): void };

/**
 * Starts appending `cache`'s progress to `file`: after the lines already there when its head is
 * `owner`'s, else in a new journal. A file whose results are the ones the cache already holds is
 * not written again (a warm run writes little more than the `started` lines). A failed write ends
 * the journal (`onError`); the check goes on, and its results are saved at the end as usual.
 */
export function openJournal(
  file: string,
  owner: JournalOwner,
  cache: ResultCache,
  onError: (error: Error) => void,
): OpenJournal {
  const head = headOf(owner);
  // Only the head is read: what follows is the earlier start's, kept as it is.
  const [first] = linesOf(file);
  const keep = first === head;
  let fd: number | undefined = openSync(file, keep ? "a" : "w");
  const close = (): void => {
    if (fd === undefined) return;
    cache.progress = undefined;
    closeSync(fd);
    fd = undefined;
  };
  const append = (line: string): void => {
    if (fd === undefined) return;
    try {
      writeSync(fd, `${line}\n`);
    } catch (error) {
      close();
      onError(error instanceof Error ? error : new Error(String(error)));
    }
  };
  // A new journal starts with its head; a kept one with a line break, which ends a line the
  // earlier start tore (an empty line reads as nothing).
  append(keep ? "" : head);
  const progress: FileProgress = {
    started(name) {
      append(JSON.stringify({ started: name }));
    },
    finished(name, entry) {
      if (unchanged(cache.files.get(name), entry)) return;
      append(`{"file":${JSON.stringify(name)},"entry":${JSON.stringify(fileSnapshot(entry))}}`);
    },
  };
  cache.progress = progress;
  return { close };
}

/** Removes the journal `file`, once the cache holds what it held; a failure leaves it to be read again. */
export function removeJournal(file: string): void {
  if (existsSync(file)) rmSync(file, { force: true });
}
