import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChecker, parseConfig } from "@stateward/core";
import type { Checker, Finding, PackageFactsConfig, RuleSetting } from "@stateward/core";
import { errors } from "../src/index.js";
import { fixture } from "./helpers.js";

/**
 * A project with a fake node_modules (copied from the fixture's `packages/`, as git keeps no
 * node_modules folder). Each package's JavaScript throws, and `declared-lib`'s declarations carry
 * `@throws`: a package is known by its contract only (0041), so neither is read.
 */
let project = "";

beforeAll(() => {
  const base = mkdtempSync(path.join(tmpdir(), "stateward-library-facts-"));
  project = path.join(base, "app");
  const source = fixture("library-facts");
  cpSync(source, project, { recursive: true });
  cpSync(path.join(source, "packages"), path.join(project, "node_modules"), { recursive: true });
  rmSync(path.join(project, "packages"), { recursive: true, force: true });
});

afterAll(() => {
  rmSync(path.dirname(project), { recursive: true, force: true });
});

const CONFIG_FACTS: PackageFactsConfig = {
  "config-lib": { go: { throws: ["ConfigError"] }, later: { rejects: ["ConfigError"] } },
};

function checker(
  facts: PackageFactsConfig = CONFIG_FACTS,
  rules: Record<string, RuleSetting> = {},
): Checker {
  const parsed = parseConfig({ preset: "recommended", plugins: [errors()], rules, facts }, project);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return createChecker({ config: parsed.value, cwd: project });
}

function hoverOn(target: Checker, name: string): string | undefined {
  const file = path.join(project, "src", "app.ts");
  const at = readFileSync(file, "utf8").indexOf(`function ${name}`) + "function ".length;
  return target.hover(file, at).join("\n\n") || undefined;
}

describe("library facts: a package is known by its contract", () => {
  let target: Checker;
  let findings: readonly Finding[];
  beforeAll(() => {
    target = checker();
    findings = target.check().findings;
  });

  const cases: readonly (readonly [string, string, string])[] = [
    [
      "the config's line states what the call throws",
      "useConfig",
      "throws: ConfigError (config-lib 3.0.0: config)",
    ],
    [
      "the config's rejects of a promise's function are what it rejects with (changed by R132: kinds are strict)",
      "useConfigAsync",
      "rejects: ConfigError (config-lib 3.0.0: config)",
    ],
    [
      "a package's `@throws` is not read",
      "useDeclared",
      "throws: others not known (from parse: declared-lib 1.2.3: its errors are not stated)",
    ],
    [
      "a package's `@throws` on a promise's function is not read",
      "useDeclaredAsync",
      "rejects: others not known (from fetchIt: declared-lib 1.2.3: its errors are not stated)",
    ],
    [
      "a package's JavaScript is not read",
      "useInferred",
      "throws: others not known (from load: inferred-lib 2.0.1: its errors are not stated)",
    ],
    [
      "a package without types is not checked",
      "useUntyped",
      "throws: others not known (from send: its type is `any`)",
    ],
  ];

  it.each(cases)("%s", (_name, fn, expected) => {
    expect(hoverOn(target, fn)).toBe(expected);
  });

  it("shows no hint when the only unknown errors come from library functions, the hover keeps them", () => {
    const file = path.join(project, "src", "app.ts");
    const text = readFileSync(file, "utf8");
    const hinted = target
      .inlayHints(file)
      .filter((hint) => hint.kind === "throws")
      .map((hint) => {
        const before = text.slice(0, hint.offset);
        return `${before.slice(before.lastIndexOf("function ") + "function ".length).split("(")[0] ?? ""}: ${hint.label}`;
      });
    // `useInferred` and `useDeclared` have only library unknowns.
    expect(hinted.filter((one) => /^use(Inferred|Declared)\b/.test(one))).toEqual([]);
    expect(hinted).toContain("useMixed: throws (unknown from `external.run`, +1)");
    expect(hoverOn(target, "useInferred")).toContain("inferred-lib");
  });

  it("a `throws` line does not settle what a promise's function rejects with (changed by R132: kinds are strict)", () => {
    const thrown = checker({ "config-lib": { later: { throws: ["ConfigError"] } } });
    thrown.check();
    // The class it throws before the promise still rejects the `async` caller; the reason names
    // the kind the line leaves out.
    expect(hoverOn(thrown, "useConfigAsync")).toBe(
      "rejects: ConfigError (config-lib 3.0.0: config) | others not known (from later: config-lib 3.0.0: its `facts` line states no `rejects`, the kind its promise needs)",
    );
  });

  it("without config facts, the call is not known", () => {
    const plain = checker({});
    plain.check();
    expect(hoverOn(plain, "useConfig")).toBe(
      "throws: others not known (from go: config-lib 3.0.0: its errors are not stated)",
    );
  });

  it("a tag on the project's function that names what a package's code throws is not checked", () => {
    const mismatched = findings
      .filter((one) => one.ruleId === "errors/throws-doc-mismatch" && one.kind === "problem")
      .map((one) => one.message);
    expect(mismatched).toEqual([]);
  });

  it("lists every package called, how its facts are known and why the rest is not", () => {
    expect(target.libraryFacts()).toEqual([
      {
        package: "config-lib",
        version: "3.0.0",
        functions: [
          { name: "go", source: "config", unknown: [] },
          { name: "later", source: "config", unknown: [] },
        ],
      },
      {
        package: "declared-lib",
        version: "1.2.3",
        functions: [
          { name: "fetchIt", source: "unknown", unknown: ["its errors are not stated"] },
          { name: "parse", source: "unknown", unknown: ["its errors are not stated"] },
        ],
      },
      {
        package: "inferred-lib",
        version: "2.0.1",
        functions: [{ name: "load", source: "unknown", unknown: ["its errors are not stated"] }],
      },
    ]);
  });
});
