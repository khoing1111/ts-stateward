import { spawn } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { journalProgress, openDiskCache } from "../src/internal.js";
import type { SaveOutcome } from "../src/internal.js";
import { KEEP_RUNS, useKey } from "../src/cache.js";
import type { Finding } from "../src/types.js";

let dir = "";

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "stateward-disk-cache-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const PROJECT = "/project";
const CONFIG = "/project/stateward.config.mjs";
const IMPLEMENTATION = "implementation";

/** The message of a save that failed; undefined for any other outcome. */
function failure(outcome: SaveOutcome): string | undefined {
  return outcome.kind === "failed" ? outcome.error.message : undefined;
}

/** Core's built module: the writers run in processes of their own, as the CLI and the server do. */
const coreModule = pathToFileURL(
  fileURLToPath(new URL("../dist/internal.js", import.meta.url)),
).href;

/** A process that saves the cache `times` times, adding a large entry before each save. */
function writer(script: string, name: string, times: number): Promise<number | null> {
  const child = spawn(process.execPath, [script, dir, name, String(times)], { stdio: "inherit" });
  return new Promise((resolve) => child.on("exit", resolve));
}

describe("the results cache on disk", () => {
  it("is always one whole JSON file while two processes write it at once", async () => {
    const script = path.join(dir, "writer.mjs");
    writeFileSync(
      script,
      [
        `import { openDiskCache } from ${JSON.stringify(coreModule)};`,
        "const [dir, name, times] = process.argv.slice(2);",
        "for (let i = 0; i < Number(times); i += 1) {",
        `  const disk = openDiskCache(dir, ${JSON.stringify(PROJECT)}, ${JSON.stringify(CONFIG)}, 1e9, ${JSON.stringify(IMPLEMENTATION)});`,
        '  disk.cache.files.set(`${name}-${i}`, { fingerprint: "f".repeat(20000), rules: new Map(), reads: new Map() });',
        "  disk.cache.changed = true;",
        "  const saved = disk.save();",
        '  if (saved.kind === "failed") { console.error(saved.error.message); process.exit(1); }',

        "}",
        "",
      ].join("\n"),
    );
    const both = Promise.all([writer(script, "a", 40), writer(script, "b", 40)]);
    const writing: { running: boolean } = { running: true };
    void both.then(() => (writing.running = false));
    let reads = 0;
    const broken: string[] = [];
    while (writing.running) {
      const file = readdirSync(dir).find((name) => /^check-[0-9a-f]+\.json$/.test(name));
      if (file !== undefined) {
        const text = readFileSync(path.join(dir, file), "utf8");
        reads += 1;
        try {
          JSON.parse(text);
        } catch {
          broken.push(text.slice(0, 80));
        }
      }
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    expect(await both).toEqual([0, 0]);
    expect(broken).toEqual([]);
    expect(reads).toBeGreaterThan(0);
    // Every writer renamed its temporary file: none is left.
    expect(readdirSync(dir).filter((name) => name.endsWith(".tmp"))).toEqual([]);
    // The last whole write is what a reader gets: the entries of both writers that it read first.
    const disk = openDiskCache(dir, PROJECT, CONFIG, 1e9, IMPLEMENTATION);
    expect(disk.cache.files.size).toBeGreaterThan(0);
    expect([...disk.cache.files.keys()].every((key) => /^[ab]-\d+$/.test(key))).toBe(true);
  });

  it("keeps the results of two implementations of one project apart", () => {
    const one = openDiskCache(dir, PROJECT, CONFIG, 1e9, "one");
    one.cache.files.set("a.ts", { fingerprint: "f", rules: new Map(), reads: new Map() });
    one.cache.changed = true;
    expect(one.save()).toEqual({ kind: "saved" });
    const two = openDiskCache(dir, PROJECT, CONFIG, 1e9, "two");
    expect(two.cache.files.size).toBe(0);
    two.cache.files.set("b.ts", { fingerprint: "f", rules: new Map(), reads: new Map() });
    two.cache.changed = true;
    expect(two.save()).toEqual({ kind: "saved" });
    // Neither replaced the other's file.
    expect([...openDiskCache(dir, PROJECT, CONFIG, 1e9, "one").cache.files.keys()]).toEqual([
      "a.ts",
    ]);
  });

  describe("when the rename fails", () => {
    function failing(codes: (string | undefined)[]) {
      const calls: string[] = [];
      const waits: number[] = [];
      const disk = openDiskCache(dir, PROJECT, CONFIG, 1e9, IMPLEMENTATION, {
        rename(from, to) {
          const code = codes[calls.length] ?? codes[codes.length - 1];
          calls.push(from);
          if (code !== undefined) throw Object.assign(new Error(`${code}: busy`), { code });
          renameSync(from, to);
        },
        wait: (ms) => waits.push(ms),
      });
      disk.cache.files.set("a.ts", { fingerprint: "f", rules: new Map(), reads: new Map() });
      disk.cache.changed = true;
      return { disk, calls, waits };
    }

    it("tries again after EPERM and saves once it works", () => {
      const { disk, calls, waits } = failing(["EPERM", "EPERM", undefined]);
      expect(disk.save()).toEqual({ kind: "saved" });
      expect(calls).toHaveLength(3);
      expect(waits).toEqual([10, 20]);
      expect(openDiskCache(dir, PROJECT, CONFIG, 1e9, IMPLEMENTATION).cache.files.size).toBe(1);
    });

    it("gives up after a few tries, with the message and no temporary file", () => {
      const { disk, calls } = failing(["EBUSY"]);
      expect(failure(disk.save())).toContain("EBUSY");
      expect(calls).toHaveLength(5);
      expect(readdirSync(dir).filter((name) => name.endsWith(".tmp"))).toEqual([]);
    });

    it("does not try again after another error", () => {
      const { disk, calls } = failing(["ENOENT"]);
      expect(failure(disk.save())).toContain("ENOENT");
      expect(calls).toHaveLength(1);
    });
  });

  describe("its size", () => {
    const finding = (message: string): Finding => ({
      kind: "unknown",
      ruleId: "demo/rule",
      message,
      hint: "",
      location: { file: "a.ts", start: 0, end: 0 },
    });

    function checkFile(): string {
      const file = readdirSync(dir).find((name) => /^check-[0-9a-f]+\.json$/.test(name));
      return file === undefined ? "" : path.join(dir, file);
    }

    /** A cache of 300 files with about 10 KB of results each under `rule`, about 3 MB. */
    function large(limit: number) {
      const disk = openDiskCache(dir, PROJECT, CONFIG, limit, IMPLEMENTATION);
      useKey(disk.cache, "rule");
      for (let i = 0; i < 300; i += 1) {
        disk.cache.files.set(`src/${String(i).padStart(3, "0")}.ts`, {
          fingerprint: "f",
          rules: new Map([["rule", { findings: [finding("x".repeat(10_000))] }]]),
          reads: new Map(),
        });
      }
      disk.cache.changed = true;
      return disk;
    }

    it("keeps every result of the run past the limit, says so, and reads them back", () => {
      const limit = 1024 * 1024;
      const saved = large(limit).save();
      const bytes = statSync(checkFile()).size;
      expect(saved).toEqual({ kind: "over-limit", bytes, limit });
      expect(bytes).toBeGreaterThan(limit);
      expect(openDiskCache(dir, PROJECT, CONFIG, limit, IMPLEMENTATION).cache.files.size).toBe(300);
    });

    it("drops the results of rules this run did not use before any of its own", () => {
      const before = large(1e9);
      before.cache.files.set("src/old.ts", {
        fingerprint: "f",
        rules: new Map([["old", { findings: [finding("y".repeat(2_000_000))] }]]),
        reads: new Map(),
      });
      useKey(before.cache, "old");
      expect(before.save()).toEqual({ kind: "saved" });
      // The next run uses only "rule": "old" is within KEEP_RUNS, but the limit needs its room.
      const next = openDiskCache(dir, PROJECT, CONFIG, 4 * 1024 * 1024, IMPLEMENTATION);
      useKey(next.cache, "rule");
      next.cache.changed = true;
      expect(next.save()).toEqual({ kind: "saved" });
      const read = openDiskCache(dir, PROJECT, CONFIG, 1e9, IMPLEMENTATION).cache;
      expect(read.files.get("src/old.ts")?.rules.size).toBe(0);
      expect(read.files.get("src/299.ts")?.rules.has("rule")).toBe(true);
    });

    it("does not parse a file another stateward version wrote", () => {
      const disk = openDiskCache(dir, PROJECT, CONFIG, 1e9, IMPLEMENTATION);
      disk.cache.files.set("a.ts", { fingerprint: "f", rules: new Map(), reads: new Map() });
      disk.cache.changed = true;
      expect(disk.save()).toEqual({ kind: "saved" });
      expect(openDiskCache(dir, PROJECT, CONFIG, 1e9, IMPLEMENTATION).cache.files.size).toBe(1);
      const file = checkFile();
      writeFileSync(
        file,
        readFileSync(file, "utf8").replace(/^\{"stateward":"[^"]*"/, '{"stateward":"0.0.1"'),
      );
      expect(openDiskCache(dir, PROJECT, CONFIG, 1e9, IMPLEMENTATION).cache.files.size).toBe(0);
    });

    it("drops the results of rules and analyses no recent run used", () => {
      const first = openDiskCache(dir, PROJECT, CONFIG, 1e9, IMPLEMENTATION);
      const rules = new Map([
        ["old", { findings: [finding("old")] }],
        ["kept", { findings: [finding("kept")] }],
      ]);
      first.cache.files.set("a.ts", { fingerprint: "f", rules, reads: new Map() });
      first.cache.analyses.set("old", { inputs: "i", fingerprint: "p" });
      first.cache.projects.set("old", { inputs: "i", findings: [] });
      useKey(first.cache, "old");
      useKey(first.cache, "kept");
      first.cache.changed = true;
      expect(first.save()).toEqual({ kind: "saved" });
      // Later runs use only "kept": after KEEP_RUNS of them, "old" goes.
      for (let run = 0; run < KEEP_RUNS; run += 1) {
        const next = openDiskCache(dir, PROJECT, CONFIG, 1e9, IMPLEMENTATION);
        expect(next.cache.files.get("a.ts")?.rules.has("old")).toBe(true);
        useKey(next.cache, "kept");
        next.cache.changed = true;
        expect(next.save()).toEqual({ kind: "saved" });
      }
      const last = openDiskCache(dir, PROJECT, CONFIG, 1e9, IMPLEMENTATION).cache;
      expect([...(last.files.get("a.ts")?.rules.keys() ?? [])]).toEqual(["kept"]);
      expect(last.analyses.size).toBe(0);
      expect(last.projects.size).toBe(0);
    });
  });

  describe("the journal of a run that did not finish", () => {
    const entry = (fingerprint: string) => ({
      fingerprint,
      rules: new Map([["rule", { findings: [] }]]),
      reads: new Map<string, string>(),
    });

    /** A run that saved run 1, then a second that finished `files` and died before its save. */
    function diedAfter(files: readonly string[], started?: string) {
      const first = openDiskCache(dir, PROJECT, CONFIG, 1e9, IMPLEMENTATION);
      useKey(first.cache, "rule");
      first.cache.files.set("kept.ts", entry("k"));
      first.cache.changed = true;
      expect(first.save()).toEqual({ kind: "saved" });
      const second = openDiskCache(dir, PROJECT, CONFIG, 1e9, IMPLEMENTATION);
      const errors: Error[] = [];
      second.keepProgress((error) => errors.push(error));
      for (const file of files) {
        second.cache.progress?.started(file);
        second.cache.progress?.finished(file, entry(`print of ${file}`));
      }
      if (started !== undefined) second.cache.progress?.started(started);
      expect(errors).toEqual([]);
      return { journal: second.journal, run: second.cache.run };
    }

    it("is read back by the next run, which counts as the same run", () => {
      const { journal, run } = diedAfter(["a.ts", "b.ts"], "c.ts");
      expect(journalProgress(journal)).toEqual({ finished: 2, inProgress: "c.ts" });
      const next = openDiskCache(dir, PROJECT, CONFIG, 1e9, IMPLEMENTATION);
      expect(next.cache.run).toBe(run);
      expect(next.cache.files.get("a.ts")?.fingerprint).toBe("print of a.ts");
      expect(next.cache.files.get("kept.ts")?.fingerprint).toBe("k");
      // Folded into the cache file at the end, then gone.
      expect(next.save()).toEqual({ kind: "saved" });
      expect(existsSync(journal)).toBe(false);
      const after = openDiskCache(dir, PROJECT, CONFIG, 1e9, IMPLEMENTATION).cache;
      expect(after.files.get("b.ts")?.fingerprint).toBe("print of b.ts");
    });

    it("leaves out a torn last line and a broken line, and reads the rest", () => {
      const { journal } = diedAfter(["a.ts", "b.ts", "c.ts"]);
      const lines = readFileSync(journal, "utf8").split("\n");
      // head, then started/finished per file: break b.ts's entry, tear the last line in half.
      const broken = lines.map((line) => (line.includes('"file":"b.ts"') ? "{not json" : line));
      const last = broken.findLastIndex((line) => line.includes('"file":"c.ts"'));
      const text = [...broken.slice(0, last), (broken[last] ?? "").slice(0, 20)].join("\n");
      writeFileSync(journal, text);
      const read = openDiskCache(dir, PROJECT, CONFIG, 1e9, IMPLEMENTATION).cache;
      expect(read.files.get("a.ts")?.fingerprint).toBe("print of a.ts");
      expect(read.files.has("b.ts")).toBe(false);
      expect(read.files.has("c.ts")).toBe(false);
      expect(journalProgress(journal)).toEqual({ finished: 1, inProgress: "c.ts" });
      // The retry appends after the torn line, and what it appends reads back.
      const retry = openDiskCache(dir, PROJECT, CONFIG, 1e9, IMPLEMENTATION);
      retry.keepProgress(() => undefined);
      retry.cache.progress?.finished("d.ts", entry("print of d.ts"));
      expect(openDiskCache(dir, PROJECT, CONFIG, 1e9, IMPLEMENTATION).cache.files.has("d.ts")).toBe(
        true,
      );
    });

    it("is not read under another owner's head", () => {
      const { journal } = diedAfter(["a.ts"]);
      writeFileSync(journal, readFileSync(journal, "utf8").replace('"journal":1', '"journal":0'));
      expect(openDiskCache(dir, PROJECT, CONFIG, 1e9, IMPLEMENTATION).cache.files.has("a.ts")).toBe(
        false,
      );
    });

    it("writes nothing for a file whose results the cache already holds", () => {
      const disk = openDiskCache(dir, PROJECT, CONFIG, 1e9, IMPLEMENTATION);
      const held = entry("same");
      disk.cache.files.set("a.ts", held);
      disk.keepProgress(() => undefined);
      disk.cache.progress?.finished("a.ts", { ...held, reads: new Map() });
      disk.cache.progress?.finished("b.ts", entry("new"));
      expect(journalProgress(disk.journal)).toEqual({ finished: 1, inProgress: undefined });
    });
  });
});
