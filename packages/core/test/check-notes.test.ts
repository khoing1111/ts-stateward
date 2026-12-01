import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  LOOSE_NULLS_FIX,
  advance,
  buildPlan,
  check,
  emptyCache,
  parseConfig,
  parseSnapshot,
  toSnapshot,
} from "../src/internal.js";
import type { CheckResult, Config, FileRule, Plugin } from "../src/internal.js";

// User trial 1.0.2 (ts-0001): without the app's packages every React rule was silent and `plan`
// called each "clean"; in a project without `strictNullChecks` the records fixes proved nothing.

let dir = "";

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "stateward-notes-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A rule that reads a library by its types: it reports every `return` it sees. */
const needsLib: FileRule = {
  kind: "file",
  meta: {
    description: "d",
    defaultSeverity: "error",
    tier: "core",
    group: "g",
    explain: "e",
    needsTypes: { library: "Lib", modules: ["some-lib"] },
    fixNeedsStrictNulls: true,
  },
  check(ctx) {
    const visit = (node: ts.Node): void => {
      if (ts.isReturnStatement(node)) ctx.report({ message: "m", hint: "h", node });
      ts.forEachChild(node, visit);
    };
    visit(ctx.sourceFile);
  },
};

const plain: FileRule = {
  ...needsLib,
  meta: { description: "d", defaultSeverity: "error", tier: "core", group: "g", explain: "e" },
};

const pack: Plugin = { name: "lib", description: "lib", rules: { uses: needsLib, other: plain } };

/** A file that uses the library: it imports it. */
const USES_LIB = 'import "some-lib";\nexport function f() {\n  return 1;\n}\n';

function project(
  compilerOptions: Record<string, unknown>,
  files: Record<string, string> = { "a.ts": USES_LIB },
): Config {
  writeFileSync(
    path.join(dir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { noEmit: true, ...compilerOptions }, include: ["src"] }),
  );
  mkdirSync(path.join(dir, "src"));
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(path.join(dir, "src", name), text);
  }
  const parsed = parseConfig({ preset: "recommended", plugins: [pack] }, dir);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.value;
}

function installTypes(): void {
  const types = path.join(dir, "node_modules", "@types", "some-lib");
  mkdirSync(types, { recursive: true });
  writeFileSync(
    path.join(types, "package.json"),
    '{ "name": "@types/some-lib", "types": "index.d.ts" }',
  );
  writeFileSync(path.join(types, "index.d.ts"), "export declare const x: number;\n");
}

describe("check: rules whose library's types are missing", () => {
  it("names them and why, and says nothing once the types are installed", () => {
    const config = project({});
    expect(check({ config, cwd: dir }).notes?.missingTypes).toEqual([
      {
        library: "Lib",
        reason: "Lib's types are not installed (install the app's dependencies)",
        rules: ["lib/uses"],
      },
    ]);
    installTypes();
    expect(check({ config, cwd: dir }).notes).toBeUndefined();
  });

  it("say nothing when no file imports the library: installing its types would not help", () => {
    const config = project(
      {},
      {
        "a.ts": "export function f() {\n  return 1;\n}\n",
        // The name in a string or a comment is not an import.
        "b.ts": '// some-lib\nexport const name = "some-lib";\n',
      },
    );
    const result = check({ config, cwd: dir });
    expect(result.notes).toBeUndefined();
    expect(result.findings.filter((one) => one.ruleId === "lib/uses")).toHaveLength(1);
  });

  it("are the same when a later run replays the recorded program from the cache", () => {
    for (const [text, expected] of [
      [USES_LIB, [["lib/uses"]]],
      ["export function f() {\n  return 1;\n}\n", undefined],
    ] as const) {
      rmSync(path.join(dir, "src"), { recursive: true, force: true });
      const config = project({}, { "a.ts": text });
      const first = emptyCache();
      const cold = check({ config, cwd: dir, cache: first });
      expect(first.programs.size).toBe(1);
      const cache = parseSnapshot(JSON.parse(JSON.stringify(toSnapshot(first))));
      const warm = check({ config, cwd: dir, cache });
      expect(cache.changed).toBe(false);
      expect(warm.notes?.missingTypes.map((one) => one.rules)).toEqual(expected);
      expect(cold.notes?.missingTypes.map((one) => one.rules)).toEqual(expected);
    }
  });

  it("count every form of import: a subpath, `import()`, `require`, an import type", () => {
    for (const text of [
      'import { x } from "some-lib/sub";\nexport const y = x;\n',
      'export const load = () => import("some-lib");\n',
      'import lib = require("some-lib");\nexport const y = lib;\n',
      'export type T = import("some-lib").X;\n',
      'export * from "some-lib";\n',
    ]) {
      rmSync(path.join(dir, "src"), { recursive: true, force: true });
      const config = project({ module: "nodenext" }, { "a.ts": text });
      expect(check({ config, cwd: dir }).notes?.missingTypes.map((one) => one.rules)).toEqual([
        ["lib/uses"],
      ]);
    }
  });

  it("count the JSX runtime a file with JSX imports", () => {
    const jsxLib: Plugin = {
      name: "lib",
      description: "lib",
      rules: {
        uses: {
          ...needsLib,
          meta: { ...needsLib.meta, needsTypes: { library: "React", modules: ["react"] } },
        },
      },
    };
    const files = { "a.tsx": "export const A = () => <div />;\n" };
    for (const [jsx, expected] of [
      ["react-jsx", ["lib/uses"]],
      ["react", ["lib/uses"]],
      ["preserve", undefined],
    ] as const) {
      rmSync(path.join(dir, "src"), { recursive: true, force: true });
      writeFileSync(
        path.join(dir, "tsconfig.json"),
        JSON.stringify({ compilerOptions: { noEmit: true, jsx }, include: ["src"] }),
      );
      mkdirSync(path.join(dir, "src"));
      for (const [name, text] of Object.entries(files))
        writeFileSync(path.join(dir, "src", name), text);
      const parsed = parseConfig({ preset: "recommended", plugins: [jsxLib] }, dir);
      if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
      const notes = check({ config: parsed.value, cwd: dir }).notes;
      expect(notes?.missingTypes[0]?.rules).toEqual(expected);
    }
  });

  it("are never clean in the plan, and `next` does not turn them on as clean", () => {
    const config = project({});
    const quiet: CheckResult = { ...check({ config, cwd: dir }), findings: [] };
    const plan = buildPlan(config, quiet);
    const row = plan.rules.find((one) => one.ruleId === "lib/uses");
    expect(row?.notChecked).toBe("Lib's types are not installed (install the app's dependencies)");
    expect(plan.rules.find((one) => one.ruleId === "lib/other")?.notChecked).toBeUndefined();
    const step = advance(plan, [], false);
    expect(step).toMatchObject({ kind: "turn-on", row: undefined });
    expect(step.kind === "turn-on" ? step.clean.map((one) => one.ruleId) : []).toEqual([
      "lib/other",
    ]);
    expect(advance(plan, ["lib/other"], false)).toMatchObject({ kind: "not-checked" });
  });
});

describe("check: projects without strictNullChecks", () => {
  it("are named once, and the fix line of a rule whose fix needs it says so", () => {
    const config = project({ strictNullChecks: false });
    const result = check({ config, cwd: dir });
    expect(result.notes?.looseNulls).toEqual([path.join(dir, "tsconfig.json")]);
    const hints = new Map(
      result.findings.flatMap((finding) =>
        finding.kind === "problem" ? [[finding.ruleId, finding.hint] as const] : [],
      ),
    );
    expect(hints.get("lib/uses")).toBe(`h\n${LOOSE_NULLS_FIX}`);
    expect(hints.get("lib/other")).toBe("h");
  });

  it("say nothing under `strict` or TypeScript 6's default", () => {
    for (const options of [{ strict: true }, {}]) {
      rmSync(path.join(dir, "src"), { recursive: true, force: true });
      installTypes();
      const result = check({ config: project(options), cwd: dir });
      expect(result.notes).toBeUndefined();
      expect(result.findings.every((finding) => finding.hint === "h")).toBe(true);
    }
  });
});
