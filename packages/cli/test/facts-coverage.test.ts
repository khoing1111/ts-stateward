import { describe, expect, it } from "vitest";
import type { FactNeed, Finding, UnnamedFact } from "@stateward/core/internal";
import {
  buildFactsCoverage,
  factsBlock,
  formatFactsCoveragePretty,
} from "../src/facts-coverage.js";

const at = { file: "/app/src/issues.ts", start: 0, end: 1 };

function notChecked(...needs: FactNeed[]): Finding {
  return withUnnamed([], ...needs);
}

function withUnnamed(unnamed: readonly UnnamedFact[], ...needs: FactNeed[]): Finding {
  return {
    kind: "unknown",
    ruleId: "nestjs/error-becomes-500",
    message: "m",
    hint: "h",
    location: at,
    needs,
    ...(unnamed.length === 0 ? {} : { unnamed }),
  };
}

const need = (name: string, states: FactNeed["states"], module = "typeorm"): FactNeed => ({
  module,
  name,
  version: "0.3.17",
  states,
});

const FINDINGS: readonly Finding[] = [
  notChecked(need("Repository.findOneBy", ["rejects"]), need("Repository.remove", ["rejects"])),
  notChecked(need("Repository.findOneBy", ["rejects"]), need("ILike", ["throws"])),
  notChecked(need("Repository.save", ["rejects"])),
  notChecked(need("DataSource.query", ["rejects"])),
  notChecked(need("get", ["throws", "rejects"], "axios")),
  { kind: "unknown", ruleId: "errors/throws-doc-mismatch", message: "m", hint: "h", location: at },
];

describe("coverage --facts", () => {
  it("groups by package, then class; a class line counts every finding of its methods (changed by R132: kinds are strict)", () => {
    expect(buildFactsCoverage(FINDINGS)).toEqual({
      packages: [
        {
          module: "typeorm",
          version: "0.3.17",
          findings: 4,
          entries: [
            {
              key: "Repository.*",
              grain: "class",
              findings: 3,
              states: ["rejects"],
              methods: [
                { name: "Repository.findOneBy", findings: 2 },
                { name: "Repository.remove", findings: 1 },
                { name: "Repository.save", findings: 1 },
              ],
            },
            // One method of its class: its own line, which claims nothing of the others.
            {
              key: "DataSource.query",
              grain: "function",
              findings: 1,
              states: ["rejects"],
              methods: [],
            },
            { key: "ILike", grain: "function", findings: 1, states: ["throws"], methods: [] },
          ],
        },
        {
          module: "axios",
          version: "0.3.17",
          findings: 1,
          entries: [
            // Changed by R132: kinds are strict, so a call needed on both kinds gets both.
            {
              key: "get",
              grain: "function",
              findings: 1,
              states: ["throws", "rejects"],
              methods: [],
            },
          ],
        },
      ],
      // R130: the calls no key can name are listed apart; none here.
      unnamed: [],
    });
  });

  it("ends with a block whose values are left for the developer, both choices in a comment (changed by R132: kinds are strict)", () => {
    expect(factsBlock(buildFactsCoverage(FINDINGS))).toBe(
      [
        "facts: {",
        '  "typeorm": {',
        '    "@versions": "0.3.17",',
        '    "Repository.*": { rejects: ["ErrorClass"] }, // the class it rejects with, or []: none; decides 3',
        '    "DataSource.query": { rejects: ["ErrorClass"] }, // the class it rejects with, or []: none; decides 1',
        '    ILike: { throws: ["ErrorClass"] }, // the class it throws, or []: none; decides 1',
        "  },",
        '  "axios": {',
        '    "@versions": "0.3.17",',
        '    get: { throws: ["ErrorClass"], rejects: ["ErrorClass"] }, // the class it throws or rejects with, or []: none; decides 1',
        "  },",
        "},",
      ].join("\n"),
    );
  });

  it("lists the calls no key can name apart, with why, counted once per finding, and gives them no line", () => {
    const words = {
      name: "Words.parse",
      reason: "it is not imported, and no module of its package names it",
    };
    const alone = withUnnamed([words, words]);
    const report = buildFactsCoverage([
      withUnnamed([words], need("Repository.save", ["rejects"])),
      alone,
    ]);
    expect(report.unnamed).toEqual([{ ...words, findings: 2 }]);
    expect(factsBlock(report)).not.toContain("Words");
    expect(formatFactsCoveragePretty(report)).toContain(
      "Package calls that cannot be named in `facts`, so no line can state them:\n  Words.parse  2  (it is not imported, and no module of its package names it)\n",
    );
    expect(formatFactsCoveragePretty(buildFactsCoverage([alone]))).toBe(
      "Package calls that cannot be named in `facts`, so no line can state them:\n  Words.parse  1  (it is not imported, and no module of its package names it)\n",
    );
  });

  it("counts the places rules judged without a line along with the findings (R132)", () => {
    const report = buildFactsCoverage(
      [notChecked(need("Repository.save", ["rejects"]))],
      [
        {
          ruleId: "nestjs/error-becomes-500",
          location: at,
          needs: [need("Repository.save", ["rejects"])],
        },
        {
          ruleId: "nestjs/error-becomes-500",
          location: at,
          unnamed: [
            {
              name: "Words.parse",
              reason: "it is not imported, and no module of its package names it",
            },
          ],
        },
      ],
    );
    expect(report.packages.map((one) => [one.module, one.findings])).toEqual([["typeorm", 2]]);
    expect(report.unnamed.map((one) => [one.name, one.findings])).toEqual([["Words.parse", 1]]);
  });

  it("says so when no call needs a line (changed by R132: reworded)", () => {
    expect(formatFactsCoveragePretty(buildFactsCoverage([]))).toBe(
      "No package call needs a `facts` line.\n",
    );
  });
});
