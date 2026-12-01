import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  applyBaseline,
  check,
  parseConfig,
  readBaseline,
  readRollout,
  removedOf,
} from "../src/internal.js";
import type { Config, Plugin, Rule } from "../src/internal.js";

/*
 * A release removes a rule (R129 removed `errors/narrow-try`, an add-on). A config, an ignore
 * comment, the rollout file and the baseline that still name it keep working: the entry has no
 * effect, and the config gets a warning that says to delete it. The plugin here stands in for the
 * errors pack, which declares its removed ids (`Plugin.removed`): core keeps none.
 */

class RemovedTestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RemovedTestError";
  }
}

const quiet: Rule = {
  kind: "file",
  meta: { description: "d", defaultSeverity: "error", tier: "core", group: "catch", explain: "d" },
  check() {
    // Reports nothing: the tests are about the removed id.
  },
};
const REMOVED = "errors/narrow-try";
const KEPT = "errors/finally-can-throw";
const errorsPack: Plugin = {
  name: "errors",
  description: "errors",
  rules: { "finally-can-throw": quiet },
  removed: [REMOVED],
};
const plugins = [errorsPack];

let dir = "";
afterEach(() => {
  if (dir !== "") rmSync(dir, { recursive: true, force: true });
  dir = "";
});

function project(code: string): string {
  dir = mkdtempSync(path.join(tmpdir(), "stateward-removed-"));
  writeFileSync(
    path.join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: { strict: true, module: "NodeNext", noEmit: true, types: [] },
      include: ["*.ts"],
    }),
  );
  writeFileSync(path.join(dir, "a.ts"), code);
  return dir;
}

function configOf(cwd: string, extra: Record<string, unknown> = {}): Config {
  const parsed = parseConfig({ preset: "recommended", plugins, ...extra }, cwd);
  if (!parsed.ok) throw new RemovedTestError(parsed.errors.join("\n"));
  return parsed.value;
}

describe("the removed ids", () => {
  it("are the ones the loaded packs declare", () => {
    expect([...removedOf(plugins)]).toEqual([REMOVED]);
    expect([...removedOf([])]).toEqual([]);
  });

  it("must be rule ids", () => {
    const broken = parseConfig({ plugins: [{ ...errorsPack, removed: ["narrow-try"] }] }, "/w");
    expect(broken.ok ? [] : broken.errors).toEqual([
      'plugin "errors": removed must be a list of rule ids ("<plugin>/<rule>")',
    ]);
  });
});

describe("a config that names a removed rule", () => {
  it("loads without it, with one warning per place", () => {
    const parsed = parseConfig(
      {
        plugins,
        addons: [REMOVED],
        rules: { [REMOVED]: "warning", [KEPT]: "off" },
        overrides: [{ files: ["src/**"], addons: [REMOVED], rules: { [REMOVED]: "off" } }],
      },
      "/work",
      "stateward.config.ts",
      (id) => (id === REMOVED ? 4 : undefined),
    );
    if (!parsed.ok) throw new RemovedTestError(parsed.errors.join("\n"));
    expect(parsed.value.addons).toEqual([]);
    expect(parsed.value.rules).toEqual({ [KEPT]: "off" });
    expect(parsed.value.overrides[0]?.rules).toEqual({});
    expect(parsed.value.overrides[0]?.addons).toEqual([]);
    expect(parsed.value.warnings).toEqual([
      "`errors/narrow-try` was removed from stateward and has no effect; delete it from stateward.config.ts:4",
    ]);
  });

  it("still stops on an id no pack ever had", () => {
    const parsed = parseConfig({ plugins, addons: ["errors/narrow-trys"] }, "/w");
    expect(parsed.ok ? [] : parsed.errors).toEqual([
      'addons: unknown add-on "errors/narrow-trys"; add-ons of the loaded plugins: none',
    ]);
  });
});

describe("an ignore comment that names a removed rule", () => {
  it("is not needed, and says so", () => {
    const cwd = project(
      `// stateward-ignore ${REMOVED}: any failure means no plan\nexport const a = 1;\n`,
    );
    const result = check({ config: configOf(cwd), cwd });
    expect(
      result.findings.map((one) =>
        one.kind === "problem" ? [one.ruleId, one.severity, one.message] : [],
      ),
    ).toEqual([
      [
        "stateward/ignore",
        "warning",
        "ignore comment is not needed: `errors/narrow-try` was removed from stateward",
      ],
    ]);
  });

  it("says which rule was removed when the comment also names one that finds nothing", () => {
    const cwd = project(
      `// stateward-ignore ${REMOVED}, ${KEPT}: any failure means no plan\nexport const a = 1;\n`,
    );
    const result = check({ config: configOf(cwd), cwd });
    expect(
      result.findings.map((one) => (one.kind === "problem" ? [one.message, one.hint] : [])),
    ).toEqual([
      [
        "ignore comment is not needed: `errors/narrow-try` was removed from stateward",
        "remove it (quick fix); `errors/finally-can-throw` finds nothing in the code it covers either",
      ],
    ]);
  });
});

describe("the rollout and baseline files that name a removed rule", () => {
  it("skips it in the rollout file", () => {
    const cwd = project("export {};\n");
    writeFileSync(
      path.join(cwd, "stateward.rollout.json"),
      JSON.stringify({ version: 1, enabled: [REMOVED, KEPT] }),
    );
    expect(readRollout(configOf(cwd))).toEqual([KEPT]);
  });

  it("neither matches nor counts its baseline entries as fixed", () => {
    const cwd = project("export {};\n");
    const config = configOf(cwd);
    const result = check({ config, cwd });
    const entry = { ruleId: REMOVED, file: "a.ts", fingerprint: "5f0c1e2d3a4b6c7d", message: "m" };
    writeFileSync(
      path.join(cwd, "stateward.baseline.json"),
      JSON.stringify({ version: 2, findings: [entry] }),
    );
    const view = applyBaseline(readBaseline(config), result, {
      configDir: cwd,
      readText: (file) => readFileSync(file, "utf8"),
      ran: new Set([KEPT]),
    });
    expect([view.fresh.findings, view.fixed]).toEqual([[], 0]);
  });
});
