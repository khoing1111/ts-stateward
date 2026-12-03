import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  addonNames,
  createChecker,
  emptyCache,
  loadAllRules,
  parseConfig,
  toSnapshot,
} from "@stateward/core/internal";
import type { CheckerSlicing, Plugin } from "@stateward/core/internal";
import { asyncFlow } from "@stateward/plugin-async";
import { errors } from "@stateward/plugin-errors";
import { nestjs } from "@stateward/plugin-nestjs";
import { node } from "@stateward/plugin-node";
import { ownership } from "@stateward/plugin-ownership";
import { react } from "@stateward/plugin-react";
import { reactContext } from "@stateward/plugin-react-context";
import { records } from "@stateward/plugin-records";
import { reducers } from "@stateward/plugin-reducers";
import { typeorm } from "@stateward/plugin-typeorm";
import { unions } from "@stateward/plugin-unions";

/**
 * What a rule reports on a file, and what it hands the project rules,
 * does not depend on what the type checker answered before. Every fixture project of every pack is
 * checked twice: with one checker, and with a new checker for each file, the files in reverse order.
 * The findings and every cached result (each file's findings and summaries, each project rule's
 * findings) must be the same.
 */

const packages = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const PACKS: readonly { folder: string; plugin: () => Plugin }[] = [
  { folder: "plugin-async", plugin: asyncFlow },
  { folder: "plugin-errors", plugin: errors },
  { folder: "plugin-nestjs", plugin: nestjs },
  { folder: "plugin-node", plugin: node },
  { folder: "plugin-ownership", plugin: ownership },
  { folder: "plugin-react", plugin: react },
  { folder: "plugin-react-context", plugin: reactContext },
  { folder: "plugin-records", plugin: records },
  { folder: "plugin-reducers", plugin: reducers },
  { folder: "plugin-typeorm", plugin: typeorm },
  { folder: "plugin-unions", plugin: unions },
];

/** Every folder under `dir` with a tsconfig.json, `node_modules` left out. */
function projectFolders(dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true });
  const here = entries.some((entry) => entry.isFile() && entry.name === "tsconfig.json");
  const below = entries
    .filter((entry) => entry.isDirectory() && entry.name !== "node_modules")
    .flatMap((entry) => projectFolders(path.join(dir, entry.name)));
  return here ? [dir, ...below] : below;
}

const PER_FILE_REVERSED: CheckerSlicing = { filesPerChecker: () => 1, reversed: true };

/** The findings and the cached results of one check, as JSON text; the error text if it threw. */
function outcome(dir: string, plugin: Plugin, slicing: CheckerSlicing | undefined): string {
  const parsed = parseConfig(
    { plugins: [plugin], preset: "strict", conventions: true, addons: addonNames([plugin]) },
    dir,
  );
  if (!parsed.ok) return `config: ${parsed.errors.join("\n")}`;
  const cache = emptyCache();
  try {
    const result = createChecker({
      config: parsed.value,
      cwd: dir,
      cache,
      uncapped: true,
      ...(slicing === undefined ? {} : { slicing }),
    }).check();
    const { files, projects, analyses } = toSnapshot(cache);
    return JSON.stringify({ findings: result.findings, files, projects, analyses }, null, 1);
  } catch (error) {
    return `threw: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** The first line where two texts part, for a readable failure. */
function firstDifference(a: string, b: string): string {
  const left = a.split("\n");
  const right = b.split("\n");
  const at = left.findIndex((line, i) => line !== right[i]);
  const line = at === -1 ? left.length : at;
  return `line ${String(line + 1)}: ${left[line] ?? "(end)"} | ${right[line] ?? "(end)"}`;
}

describe("results do not depend on the type checker's history", () => {
  for (const { folder, plugin } of PACKS) {
    it(`gives the same results on the fixtures of ${folder} with a new checker per file, in reverse order`, async () => {
      const pack = plugin();
      // The pack as built, not the source modules the test setup loads.
      await loadAllRules([pack]);
      const fixtures = path.join(packages, folder, "test", "fixtures");
      const differences: string[] = [];
      let checked = 0;
      for (const dir of projectFolders(fixtures)) {
        const one = outcome(dir, pack, undefined);
        if (one.startsWith("{")) checked += 1;
        const perFile = outcome(dir, pack, PER_FILE_REVERSED);
        if (one !== perFile) {
          differences.push(`${path.relative(fixtures, dir)}: ${firstDifference(one, perFile)}`);
        }
      }
      expect(differences).toEqual([]);
      expect(checked).toBeGreaterThan(0);
    }, 600_000);
  }
});
