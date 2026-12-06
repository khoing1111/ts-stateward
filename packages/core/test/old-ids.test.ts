import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";
import { check, parseConfig, readBaseline, readRollout } from "../src/internal.js";
import type { Config, Plugin, Rule } from "../src/internal.js";

/*
 * Rule ids a release renamed or removed are not read any more: an old id is an unknown rule id in
 * the config, an ignore comment and the rollout file, and an entry of the baseline names a rule
 * that no longer runs.
 */

class OldIdTestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OldIdTestError";
  }
}

/** Reports each `switch`. */
const switches: Rule = {
  kind: "file",
  meta: {
    description: "d",
    defaultSeverity: "error",
    tier: "core",
    group: "cases",
    explain: "d",
  },
  check(ctx) {
    const visit = (node: ts.Node): void => {
      if (ts.isSwitchStatement(node)) {
        ctx.report({ node, message: "`switch` does not handle a case", hint: "add it" });
      }
      ts.forEachChild(node, visit);
    };
    visit(ctx.sourceFile);
  },
};
const unionsPack: Plugin = {
  name: "unions",
  description: "unions",
  rules: { "non-exhaustive-switch": switches },
};
const plugins = [unionsPack];
const OLD = "unions/default-hides-cases";
const NOW = "unions/non-exhaustive-switch";

let dir = "";
afterEach(() => {
  if (dir !== "") rmSync(dir, { recursive: true, force: true });
  dir = "";
});

function project(code: string): string {
  dir = mkdtempSync(path.join(tmpdir(), "stateward-old-ids-"));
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
  if (!parsed.ok) throw new OldIdTestError(parsed.errors.join("\n"));
  return parsed.value;
}

const SWITCH =
  "export function f(x: 1 | 2): number {\n  switch (x) {\n    default:\n      return 0;\n  }\n}\n";

describe("an old rule id", () => {
  it("is an unknown rule id in the config", () => {
    const parsed = parseConfig(
      { preset: "recommended", plugins, rules: { [OLD]: "off" } },
      "/work",
    );
    expect(parsed.ok).toBe(false);
    if (parsed.ok) throw new OldIdTestError("expected an error");
    expect(parsed.errors).toEqual([
      `rules: unknown rule id "${OLD}"; rules of the loaded plugins: ${NOW}`,
    ]);
  });

  it("is not a rule in an ignore comment, and the comment ignores nothing", () => {
    const cwd = project(`// stateward-ignore ${OLD}: every value is 0\n${SWITCH}`);
    const result = check({ config: configOf(cwd), cwd });
    expect(result.ignored ?? []).toEqual([]);
    const notice = result.findings.find((one) => one.ruleId === "stateward/ignore");
    if (notice?.kind !== "problem") throw new OldIdTestError("expected a problem");
    expect([notice.severity, notice.message]).toEqual([
      "error",
      `\`${OLD}\` is not a stateward rule`,
    ]);
    expect(result.findings.map((one) => one.ruleId)).toContain(NOW);
  });

  it("stops the rollout file, which says which rule to remove", () => {
    const cwd = project("export {};\n");
    writeFileSync(
      path.join(cwd, "stateward.rollout.json"),
      JSON.stringify({ version: 1, enabled: [OLD] }),
    );
    expect(() => readRollout(configOf(cwd))).toThrow(
      `lists "${OLD}", which is not a rule of your packs`,
    );
  });

  it("stays in the baseline file without matching anything", () => {
    const cwd = project(SWITCH);
    const config = configOf(cwd);
    const old = { ruleId: OLD, file: "a.ts", fingerprint: "5f0c1e2d3a4b6c7d", message: "m" };
    writeFileSync(
      path.join(cwd, "stateward.baseline.json"),
      JSON.stringify({ version: 2, findings: [old] }),
    );
    expect(readBaseline(config)?.entries.map((entry) => entry.ruleId)).toEqual([OLD]);
  });
});
