import {
  cpSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyConfigEdit,
  check,
  factLineEdit,
  loadAllRules,
  parseConfig,
} from "@stateward/core/internal";
import type { CheckResult, FactNeed, Finding, UnstatedPlace } from "@stateward/core";
import { errors } from "@stateward/plugin-errors";
import { nestjs } from "@stateward/plugin-nestjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildFactsCoverage,
  factsBlock,
  formatFactsCoveragePretty,
} from "../src/facts-coverage.js";

/*
 * R130: every `facts` line stateward suggests, in a hint, a quick fix or `coverage --facts`, works
 * when pasted. The fixture reaches package calls in each way that once gave a line that did not
 * load: a guard and a service by a deep path, a default re-exported by a project module, a global
 * a module exports and one no module exports, three calls in one route (a sync method, a
 * constructor, an async method), and an untyped `require`.
 *
 * R131 and R132: a package with two sets of typings (`index.d.ts` and `index.d.cts`, as axios
 * ships), checked with the project's module setting as `NodeNext`, `Node16` and `CommonJS`; a
 * callable module (`export =` of a function) re-exported by a project module; and chains of
 * unstated calls. Every line stateward gives is read back with `factTarget` first (`factKeyOf`).
 */
const fixtures = fileURLToPath(new URL("fixtures", import.meta.url));
const nestTypes = fileURLToPath(
  new URL("../../plugin-nestjs/node_modules/@nestjs", import.meta.url),
);
const CONFIG = "stateward.config.json";
// R132: by default a package call no `facts` line states is counted apart, not "not checked"; the
// R130 tests read the per-route finding and its hint, so they ask for it.
const BASE = JSON.stringify({
  preset: "recommended",
  addons: ["nestjs/error-becomes-500"],
  rules: { "nestjs/error-becomes-500": ["error", { unstatedCalls: "not-checked" }] },
});
/** The default: such calls are the run's unstated places (`CheckResult.unstated`). */
const DEFAULT = JSON.stringify({ preset: "recommended", addons: ["nestjs/error-becomes-500"] });
let work = "";
const copies: string[] = [];

/** A copy of the fixture, with its tsconfig's module setting as `module` when given. */
function copyFixture(module?: "Node16" | "CommonJS"): string {
  const dir = mkdtempSync(path.join(fixtures, "tmp-"));
  copies.push(dir);
  cpSync(path.join(fixtures, "fact-keys"), dir, { recursive: true });
  cpSync(path.join(dir, "packages"), path.join(dir, "node_modules"), { recursive: true });
  rmSync(path.join(dir, "packages"), { recursive: true, force: true });
  // The fixture's routes are NestJS's: its types come from the pack's own install.
  symlinkSync(realpathSync(nestTypes), path.join(dir, "node_modules", "@nestjs"), "dir");
  if (module !== undefined) {
    const file = path.join(dir, "tsconfig.json");
    const text = readFileSync(file, "utf8").replace(
      /"module": "NodeNext",\s*"moduleResolution": "NodeNext",/,
      module === "Node16"
        ? '"module": "Node16", "moduleResolution": "Node16",'
        : '"module": "CommonJS",',
    );
    writeFileSync(file, text);
  }
  return dir;
}

beforeAll(async () => {
  await loadAllRules([errors(), nestjs()]);
  work = copyFixture();
});

afterAll(() => {
  for (const dir of copies) rmSync(dir, { recursive: true, force: true });
});

type Unknown = Extract<Finding, { kind: "unknown" }>;

function run(configText: string = BASE, cwd: string = work): CheckResult {
  const input: unknown = JSON.parse(configText);
  if (typeof input !== "object" || input === null) throw new Error("not an object");
  const parsed = parseConfig({ ...input, plugins: [errors(), nestjs()] }, cwd);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return check({ config: parsed.value, cwd });
}

function unknowns(result: CheckResult): Unknown[] {
  return result.findings.filter((one): one is Unknown => one.kind === "unknown");
}

/** The "not checked" finding of a route (`GET /reports/<route>`), or of the routes' guard. */
function routeFinding(found: readonly Unknown[], route: string): Unknown | undefined {
  return found.find((one) => one.message.includes(`\`GET /reports/${route}\``));
}

/** The config with a `facts` value as JSON, read from code: its identifier names quoted. */
function withFacts(code: string, base: string = BASE): string {
  const json = code
    .replace(/\/\/[^\n]*/g, "")
    .replace(/,(\s*[}\]])/g, "$1")
    .replace(/([{,]\s*)([A-Za-z_$][\w$]*): /g, '$1"$2": ');
  const facts: unknown = JSON.parse(json);
  const config: unknown = JSON.parse(base);
  return JSON.stringify({ ...(typeof config === "object" ? config : {}), facts });
}

/** The `facts` line a hint gives, as written in it. */
function hintLine(hint: string): string {
  const written = /`facts: (\{.*\})`/.exec(hint)?.[1];
  if (written === undefined) throw new Error(`no facts line in: ${hint}`);
  return written;
}

/** The config with the quick fix's line written into it. */
function quickFixed(need: FactNeed): string {
  const edit = factLineEdit(CONFIG, BASE, need, "nothing");
  if (edit === undefined) throw new Error("no edit");
  return applyConfigEdit(BASE, edit);
}

const ROUTES = ["deep", "day", "bytes", "three", "dual", "instance", "chain", "saved"] as const;

describe("the facts line of a package call (R130)", () => {
  let before: Unknown[] = [];
  beforeAll(() => {
    before = unknowns(run());
  });

  it("keys the module as the project imports it, follows a project re-export out, and names a global from a module that exports it", () => {
    const needs = (route: string): readonly FactNeed[] | undefined =>
      routeFinding(before, route)?.needs;
    expect(needs("deep")).toEqual([
      {
        module: "deepkit/lib/audit/audit-log",
        name: "AuditLog.write",
        version: "3.1.0",
        states: ["rejects"],
      },
    ]);
    expect(needs("day")).toEqual([
      { module: "daykit", name: "default", version: "1.4.0", states: ["throws"] },
    ]);
    expect(needs("bytes")).toEqual([
      { module: "bytekit", name: "ByteBlock.from", version: "5.0.0", states: ["throws"] },
    ]);
    expect(routeFinding(before, "day")?.hint).toBe(
      'state what it throws in the config, for the version the project runs: `facts: { "daykit": { "@versions": "1.4.0", default: { throws: ["ErrorClass"] } } }`',
    );
  });

  it("carries every unstated call of a route, each of the kind its function gives: a sync method and a constructor throw, an async method rejects", () => {
    expect(routeFinding(before, "three")?.needs).toEqual([
      {
        module: "deepkit/lib/audit/audit-log",
        name: "AuditLog.note",
        version: "3.1.0",
        states: ["throws"],
      },
      {
        module: "deepkit/lib/audit/audit-log",
        name: "AuditEntry",
        version: "3.1.0",
        states: ["throws"],
      },
      {
        module: "deepkit/lib/audit/audit-log",
        name: "AuditLog.write",
        version: "3.1.0",
        states: ["rejects"],
      },
    ]);
  });

  it.each(ROUTES)(
    "the hint's line for `%s`, pasted as written, changes the route's finding",
    (route) => {
      const finding = routeFinding(before, route);
      if (finding === undefined) throw new Error(`no finding for ${route}`);
      const after = routeFinding(unknowns(run(withFacts(hintLine(finding.hint)))), route);
      expect(after?.message).not.toBe(finding.message);
      // The first call is decided: its line names `ErrorClass`, a class stateward does not know.
      expect(after?.needs?.[0]).not.toEqual(finding.needs?.[0]);
    },
  );

  it("the quick fix's line for each call settles it: its need is gone when the check runs again", () => {
    const all = new Map(
      before.flatMap((one) =>
        (one.needs ?? []).map((need) => [`${need.module} ${need.name}`, need]),
      ),
    );
    expect(all.size).toBe(11);
    for (const [key, need] of all) {
      const after = unknowns(run(quickFixed(need)));
      expect(
        after.flatMap((one) => (one.needs ?? []).map((n) => `${n.module} ${n.name}`)),
      ).not.toContain(key);
    }
    // All three lines of the `three` route, written, check the route: nothing reaches it.
    let text = BASE;
    for (const need of routeFinding(before, "three")?.needs ?? []) {
      const edit = factLineEdit(CONFIG, text, need, "nothing");
      if (edit === undefined) throw new Error("no edit");
      text = applyConfigEdit(text, edit);
    }
    expect(routeFinding(unknowns(run(text)), "three")).toBeUndefined();
  });

  it("the coverage block, pasted, decides every call it lists; a global no module exports is listed apart with why", () => {
    const report = buildFactsCoverage(before);
    expect(report.unnamed).toEqual([
      {
        name: "WordList.split",
        reason: "it is not imported, and no module of its package names it",
        findings: 1,
      },
    ]);
    const block = factsBlock(report);
    // Changed by R132: kinds are strict, so a class with a sync and an async method gets both.
    expect(block).toContain('"AuditLog.*": { throws: ["ErrorClass"], rejects: ["ErrorClass"] }');
    expect(formatFactsCoveragePretty(report)).toContain(
      "Package calls that cannot be named in `facts`, so no line can state them:\n  WordList.split  1  (it is not imported, and no module of its package names it)\n",
    );
    const after = unknowns(run(withFacts(block.replace(/^facts: /, "").replace(/,$/, ""))));
    expect(after.flatMap((one) => one.needs ?? [])).toEqual([]);
    for (const route of ROUTES) {
      expect(routeFinding(after, route)?.message).not.toBe(routeFinding(before, route)?.message);
    }
  });

  it("a global no module exports gets no line: the hint says why", () => {
    const words = routeFinding(before, "words");
    expect(words?.needs).toBeUndefined();
    expect(words?.unnamed).toEqual([
      {
        name: "WordList.split",
        reason: "it is not imported, and no module of its package names it",
      },
    ]);
    expect(words?.hint).toBe(
      "`WordList.split` cannot be named in `facts` (it is not imported, and no module of its package names it): catch its errors where it is called, so the route can be checked",
    );
  });

  it("a call through an untyped `require` says to import the module so its types load, not `@throws`", () => {
    const legacy = routeFinding(before, "legacy");
    expect(legacy?.message).toBe(
      "not checked: whether `GET /reports/legacy` answers 500: `legacy.run` (its type is `any`)",
    );
    expect(legacy?.hint).toBe(
      "import the module with `import … from`, so its types load and the call can be named in `facts`",
    );
    expect(legacy?.needs).toBeUndefined();
  });

  it("keys a guard imported by a deep path by that path; its hint's line, pasted, decides the guard", () => {
    const guard = before.find((one) => one.ruleId === "nestjs/convention/unauthenticated-route");
    expect(guard?.hint).toBe(
      'state whether `PermissionGuard` authenticates in the config: `facts: { "deepkit/lib/security/permission.guard": { "@versions": "3.1.0", PermissionGuard: { authenticates: true } } }` (`false` when it does not)',
    );
    const after = unknowns(run(withFacts(hintLine(guard?.hint ?? ""))));
    expect(after.filter((one) => one.ruleId === "nestjs/convention/unauthenticated-route")).toEqual(
      [],
    );
  });
});

/** The unstated place of a route (`GET /reports/<route>`), by where the route is declared. */
function placeOf(result: CheckResult, dir: string, route: string): UnstatedPlace | undefined {
  const file = path.join(dir, "src", "app.ts");
  const at = readFileSync(file, "utf8").indexOf(`@Get("${route}")`);
  return (result.unstated ?? []).find(
    (one) => one.location.file === file && one.location.start > at,
  );
}

describe.each(["NodeNext", "Node16", "CommonJS"] as const)(
  "the facts lines of a package with two sets of typings, and of a callable module, with `module: %s` (R132)",
  (module) => {
    let dir = "";
    let before: CheckResult | undefined;
    beforeAll(() => {
      dir = module === "NodeNext" ? work : copyFixture(module);
      before = run(DEFAULT, dir);
    });

    it("names every call: a function, a default's method and an instance's method of the package, and a callable module re-exported by a project module", () => {
      if (before === undefined) throw new Error("not run");
      const result = before;
      const needs = (route: string): string[] =>
        (placeOf(result, dir, route)?.needs ?? []).map(
          (one) => `${one.module} ${one.name} ${one.states.join(",")}`,
        );
      expect(needs("dual")).toEqual(["dualkit get rejects", "dualkit isDualError throws"]);
      expect(needs("instance")).toEqual(["dualkit get rejects"]);
      // Every unstated call of a chain, in one round.
      expect(needs("chain")).toEqual([
        "stampkit default throws",
        "stampkit Stamp.add throws",
        "stampkit Stamp.format throws",
      ]);
      expect(needs("saved")).toEqual([
        "stampkit default throws",
        "stampkit Stamp.add throws",
        "stampkit Stamp.save rejects",
      ]);
      expect((result.unstated ?? []).flatMap((one) => one.unnamed ?? [])).toEqual([
        {
          name: "WordList.split",
          reason: "it is not imported, and no module of its package names it",
        },
      ]);
      // The route is judged on what is known: no "not checked" for those calls.
      expect(unknowns(result).filter((one) => one.needs !== undefined)).toEqual([]);
    });

    it("the coverage block, pasted, decides every call it lists", () => {
      if (before === undefined) throw new Error("not run");
      const block = factsBlock(buildFactsCoverage(before.findings, before.unstated));
      const after = run(withFacts(block.replace(/^facts: /, "").replace(/,$/, ""), DEFAULT), dir);
      expect((after.unstated ?? []).flatMap((one) => one.needs ?? [])).toEqual([]);
    });
  },
);
