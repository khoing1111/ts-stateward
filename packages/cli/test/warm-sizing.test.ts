import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { main, needsMemoryPlan } from "../src/main.js";
import type { CliEnv } from "../src/main.js";

/** The `memory` option of every `createChecker` call: present only when the check sizes projects. */
const memoryOptions = vi.hoisted((): { asked: boolean[] } => ({ asked: [] }));

vi.mock("@stateward/core/internal", async (importOriginal) => {
  const original = await importOriginal<typeof import("@stateward/core/internal")>();
  return {
    ...original,
    createChecker: (...given: Parameters<typeof original.createChecker>) => {
      memoryOptions.asked.push(given[0].memory !== undefined);
      return original.createChecker(...given);
    },
  };
});

const example = fileURLToPath(new URL("../../../examples/basic", import.meta.url));

let cacheDir = "";

beforeEach(() => {
  cacheDir = mkdtempSync(path.join(tmpdir(), "stateward-warm-sizing-"));
  memoryOptions.asked = [];
});

afterEach(() => {
  rmSync(cacheDir, { recursive: true, force: true });
});

async function check(argv: readonly string[]): Promise<void> {
  const env: CliEnv = {
    cwd: example,
    stdout: () => undefined,
    stderr: () => undefined,
    color: false,
    environment: {},
    cacheDir: () => cacheDir,
  };
  await main(["check", ...argv], env);
}

describe("when the check sizes the projects", () => {
  it("sizes when a limit was set, or when no results are cached", () => {
    expect(needsMemoryPlan({ budget: 2048, cachedFiles: 40, canAdvise: true })).toBe(true);
    expect(needsMemoryPlan({ budget: undefined, cachedFiles: 0, canAdvise: true })).toBe(true);
    expect(needsMemoryPlan({ budget: undefined, cachedFiles: 40, canAdvise: true })).toBe(false);
  });

  it("does not size a cold run where the heap cannot be watched, and plans a set limit", () => {
    expect(needsMemoryPlan({ budget: undefined, cachedFiles: 0, canAdvise: false })).toBe(false);
    expect(needsMemoryPlan({ budget: 2048, cachedFiles: 0, canAdvise: false })).toBe(true);
  });

  it("sizes the cold run and not the warm one that follows", async () => {
    await check([]);
    await check([]);
    expect(memoryOptions.asked).toEqual([true, false]);
  });

  it("sizes again with --no-cache", async () => {
    await check([]);
    await check(["--no-cache"]);
    expect(memoryOptions.asked).toEqual([true, true]);
  });
});
