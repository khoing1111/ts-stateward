import { describe, expect, it } from "vitest";
import { check, createChecker, parseConfig } from "@stateward/core";
import type { Config, Finding } from "@stateward/core";
import { emptyCache, toSnapshot } from "@stateward/core/internal";
import { errors } from "../src/index.js";
import { fixture } from "./helpers.js";

/** The rules of the pack that solve the throws facts. */
const READERS = [
  "errors/catch-misses-error",
  "errors/throws-doc-mismatch",
  "errors/must-handle-error",
  "errors/render-throw-without-boundary",
] as const;

const FIXTURES = [
  fixture("catch-misses-error/flagged"),
  fixture("must-handle-error/flagged"),
  fixture("react-boundaries/flagged"),
  fixture("throws-doc-mismatch/flagged"),
];

function configOf(dir: string): Config {
  const parsed = parseConfig({ preset: "recommended", plugins: [errors()] }, dir);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.value;
}

/** Whether a summary is, or holds, a file's throws facts (`ThrowsSummary`). */
function holdsThrows(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  if ("functions" in value && "classes" in value && "module" in value) return true;
  return Object.values(value).some(holdsThrows);
}

const ids = (findings: readonly Finding[]): string[] =>
  findings.map((one) => `${one.ruleId} ${one.location.file}:${String(one.location.start)}`);

describe("errors: one throws summary per file", () => {
  it.each(FIXTURES)("keeps the throws facts of a file once in the results cache: %s", (dir) => {
    const cache = emptyCache();
    const result = createChecker({ config: configOf(dir), cwd: dir, cache }).check();
    expect(result.findings.some((one) => READERS.some((id) => id === one.ruleId))).toBe(true);
    const snapshot = toSnapshot(cache);
    const files = Object.values(snapshot.files);
    expect(files.length).toBeGreaterThan(0);
    for (const entry of files) {
      const carrying = Object.values(entry.rules).filter(
        (rule) => rule.summary !== undefined && holdsThrows(JSON.parse(rule.summary)),
      );
      // The `errors/throws` analysis's own summary, and no rule's.
      expect(carrying.length).toBeLessThanOrEqual(1);
    }
  });

  it.each(READERS)("computes the analysis for %s when it runs alone", (ruleId) => {
    for (const dir of FIXTURES) {
      const config = configOf(dir);
      const all = check({ config, cwd: dir }).findings.filter((one) => one.ruleId === ruleId);
      const alone = check({ config, cwd: dir, rules: { kind: "only", ruleId } }).findings;
      expect(ids(alone)).toEqual(ids(all));
    }
  });
});
