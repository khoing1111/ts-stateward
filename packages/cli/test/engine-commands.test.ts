import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TightMemory } from "@stateward/core/internal";
import { RESTARTS_NOTE_ENV } from "../src/heap.js";
import { main } from "../src/main.js";
import type { CliEnv } from "../src/main.js";

/*
 * Every command that runs the check engine asks for the same slices, memory plan and note. The
 * checker is replaced by one that records what it was asked and stops, so no project is checked.
 */
type Asked = Parameters<typeof import("@stateward/core/internal").createChecker>[0];

const seen = vi.hoisted(
  (): {
    asked: unknown[];
    heap: "node" | "none";
    tight: { limitMb: number; neededMb: number } | undefined;
    answers: string[];
  } => ({ asked: [], heap: "node", tight: undefined, answers: [] }),
);

vi.mock("@stateward/core/internal", async (importOriginal) => {
  const original = await importOriginal<typeof import("@stateward/core/internal")>();
  return {
    ...original,
    processHeap: () => (seen.heap === "none" ? undefined : original.processHeap()),
    createChecker: (...given: Parameters<typeof original.createChecker>) => {
      seen.asked.push(given[0]);
      const tight: TightMemory = {
        limitMb: 3072,
        neededMb: 2400,
        tsconfig: "/p/tsconfig.json",
        suggestedMb: 5120,
        machineMb: 16_384,
      };
      if (seen.tight !== undefined && given[0].memory?.tight?.(tight) === "stop") {
        throw new original.TightMemoryDeclined(tight);
      }
      throw new Error("stopped by the test");
    },
  };
});

let dir = "";
let cacheDir = "";

beforeEach(() => {
  seen.asked = [];
  seen.heap = "node";
  seen.tight = undefined;
  dir = mkdtempSync(path.join(tmpdir(), "stateward-engine-commands-"));
  cacheDir = path.join(dir, "cache");
  mkdirSync(cacheDir);
  writeFileSync(
    path.join(dir, "stateward.config.mjs"),
    'export default { preset: "recommended", plugins: [], rollout: true, slices: "one", restarts: 2 };\n',
  );
  writeFileSync(path.join(dir, "tsconfig.json"), JSON.stringify({ include: ["*.ts"] }));
  writeFileSync(path.join(dir, "a.ts"), "export const a = 1;\n");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function run(
  argv: readonly string[],
  extra: Partial<CliEnv> = {},
  environment: Record<string, string> = {},
) {
  let stderr = "";
  const env: CliEnv = {
    cwd: dir,
    stdout: () => undefined,
    stderr: (text) => (stderr += text),
    color: false,
    environment,
    cacheDir: () => cacheDir,
    ...extra,
  };
  const code = await main(argv, env);
  return { code, stderr };
}

const asked = (): Asked[] => seen.asked.filter((one): one is Asked => typeof one === "object");

const ENGINE_COMMANDS = ["check", "plan", "baseline", "next", "coverage", "deps", "guarantees"];

describe("the commands that run the check engine", () => {
  it("take the config's slices and the memory plan of a cold run, every one of them", async () => {
    for (const command of ENGINE_COMMANDS) {
      seen.asked = [];
      await run([command]);
      const [options] = asked();
      expect(options?.checkers?.strategy, command).toEqual({ kind: "one" });
      expect(options?.memory?.mb, command).toBeGreaterThan(0);
      expect(options?.memory?.slices, command).toBe(false);
      expect(options?.memory?.tight, command).toBeTypeOf("function");
    }
  });

  it("take the flag before the config, and plan for a limit given with --max-memory", async () => {
    for (const command of ENGINE_COMMANDS) {
      seen.asked = [];
      await run([command, "--slices", "files:100", "--max-memory", "4096"]);
      const [options] = asked();
      expect(options?.checkers?.strategy, command).toEqual({ kind: "files", files: 100 });
      expect(options?.memory?.slices, command).toBe(true);
    }
  });

  it("tell the process that watches them how many restarts the config allows", async () => {
    for (const command of ENGINE_COMMANDS) {
      const note = path.join(dir, `restarts-${command}`);
      await run([command], {}, { [RESTARTS_NOTE_ENV]: note });
      expect(readFileSync(note, "utf8"), command).toBe("2");
    }
  });
});

describe("a tight limit", () => {
  const answer = (reply: string): Partial<CliEnv> => ({
    ask: (question) => {
      seen.answers.push(question);
      return reply;
    },
  });

  it("is said once and the run stops, with a short line after a no", async () => {
    seen.tight = { limitMb: 3072, neededMb: 2400 };
    seen.answers = [];
    const { code, stderr } = await run(["plan"], answer("n\n"));
    expect(code).toBe(2);
    expect(stderr.match(/memory is tight/g)).toHaveLength(1);
    expect(stderr).toContain("stateward: stopped: nothing was checked\n");
    expect(seen.answers).toEqual(["Continue with 3,072 MB? [Y/n] "]);
  });
});

describe("a runtime whose heap cannot be watched", () => {
  it("has no guard and no note, and plans only for a limit that was set", async () => {
    seen.heap = "none";
    await run(["check"]);
    const [cold] = asked();
    expect(cold?.checkers).toEqual({ strategy: { kind: "one" } });
    expect(cold?.memory).toBeUndefined();
    seen.asked = [];
    await run(["check", "--max-memory", "4096"]);
    const [limited] = asked();
    expect(limited?.memory?.slices).toBe(true);
    expect(limited?.memory?.tight).toBeUndefined();
  });

  it("says so once with --verbose", async () => {
    seen.heap = "none";
    const { stderr } = await run(["check", "--verbose"]);
    expect(stderr.match(/the heap guard and the memory note are off/g)).toHaveLength(1);
    expect((await run(["check"])).stderr).not.toContain("heap guard");
  });
});
