import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createChecker, parseConfig } from "../src/index.js";
import type { Json, Plugin, ProjectRule, ReportInput } from "../src/index.js";
import { meta } from "./probe-plugin.js";

let dir = "";

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "stateward-reports-"));
  writeFileSync(
    path.join(dir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true, noEmit: true, types: [] }, files: ["a.ts"] }),
  );
  writeFileSync(path.join(dir, "a.ts"), "export const a = 1;\n");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Summarizes each file as the length of its text, and reports nothing. */
const lengths: ProjectRule = {
  kind: "project",
  meta,
  summarize: (ctx) => ({ length: ctx.sourceFile.text.length }),
  check: () => undefined,
};

function plugin(reports: unknown): Plugin {
  // The config reads a plugin as unknown data first: a malformed report is refused there.
  const value: Record<string, unknown> = {
    name: "probe",
    description: "probe plugin",
    rules: { lengths },
    reports,
  };
  const parsed = parseConfig({ plugins: [value] }, dir);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  const [first] = parsed.value.plugins;
  if (first === undefined) throw new Error("no plugin");
  return first;
}

describe("plugin reports", () => {
  it("run on the summaries of the check before them", () => {
    const probe = plugin({
      sizes: {
        help: "Show each file's length.",
        run: ({ projectSummaries, place }: ReportInput) => {
          const summaries = projectSummaries("probe/lengths");
          const rows = [...(summaries ?? new Map<string, Json>())].map(([file, summary]) => ({
            ...place({ file, start: 0, end: 0 }),
            summary,
          }));
          return { rows, text: `${String(rows.length)} files\n` };
        },
      },
    });
    const parsed = parseConfig({ plugins: [probe], preset: "recommended" }, dir);
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const checker = createChecker({
      config: parsed.value,
      cwd: dir,
      rules: { kind: "all" },
      cache: false,
    });
    checker.check();
    const output = checker.report("probe", "sizes", (location) => ({
      file: path.basename(location.file),
      line: 1,
    }));
    expect(output).toEqual({
      rows: [{ file: "a.ts", line: 1, summary: { length: 20 } }],
      text: "1 files\n",
    });
    expect(checker.report("probe", "constructor", () => ({ file: "", line: 0 }))).toBeUndefined();
    expect(checker.report("other", "sizes", () => ({ file: "", line: 0 }))).toBeUndefined();
  });

  it.each([
    [[], "reports must be an object of report names to { help, run }"],
    [
      { Routes: { help: "x", run: () => undefined } },
      'report "Routes" must be named in kebab-case',
    ],
    [{ routes: { run: () => undefined } }, 'report "routes": help must be a non-empty string'],
    [{ routes: { help: "x" } }, 'report "routes": run must be a function'],
  ])("refuses a malformed report %#", (reports, error) => {
    expect(() => plugin(reports)).toThrow(error);
  });
});
