import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { check, loadAllRules, parseConfig } from "@stateward/core/internal";
import type { CheckResult, PackageFactsConfig } from "@stateward/core";
import { errors } from "@stateward/plugin-errors";
import { nestjs } from "@stateward/plugin-nestjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildFactsCoverage, factsBlock } from "../src/facts-coverage.js";

/*
 * R133: every call of a chain is listed in the first `coverage --facts`, even when the code of
 * each call is long enough to be shortened; and the kinds stateward suggests for a call are kinds
 * it never warns of.
 */
const fixtures = fileURLToPath(new URL("fixtures", import.meta.url));
const nestTypes = fileURLToPath(
  new URL("../../plugin-nestjs/node_modules/@nestjs", import.meta.url),
);
const BASE = { preset: "recommended", addons: ["nestjs/error-becomes-500"] };
let work = "";

beforeAll(async () => {
  await loadAllRules([errors(), nestjs()]);
  work = mkdtempSync(path.join(fixtures, "tmp-"));
  cpSync(path.join(fixtures, "fact-chains"), work, { recursive: true });
  cpSync(path.join(work, "packages"), path.join(work, "node_modules"), { recursive: true });
  rmSync(path.join(work, "packages"), { recursive: true, force: true });
  symlinkSync(realpathSync(nestTypes), path.join(work, "node_modules", "@nestjs"), "dir");
});

afterAll(() => {
  if (work !== "") rmSync(work, { recursive: true, force: true });
});

function run(facts?: unknown): CheckResult {
  const parsed = parseConfig(
    { ...BASE, ...(facts === undefined ? {} : { facts }), plugins: [errors(), nestjs()] },
    work,
  );
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return check({ config: parsed.value, cwd: work });
}

/** The needs of a route (`GET /reports/<route>`), as `module name kinds`. */
function needs(result: CheckResult, route: string): string[] {
  const file = path.join(work, "src", "app.ts");
  const at = readFileSync(file, "utf8").indexOf(`@Get("${route}")`);
  const place = (result.unstated ?? []).find(
    (one) => one.location.file === file && one.location.start > at,
  );
  return (place?.needs ?? []).map((one) => `${one.module} ${one.name} ${one.states.join(",")}`);
}

/** The block `coverage --facts` prints, read as the config's `facts` value. */
function pasted(result: CheckResult): unknown {
  const block = factsBlock(buildFactsCoverage(result.findings, result.unstated));
  const json = block
    .replace(/^facts: /, "")
    .replace(/,$/, "")
    .replace(/\/\/[^\n]*/g, "")
    .replace(/,(\s*[}\]])/g, "$1")
    .replace(/([{,]\s*)([A-Za-z_$][\w$]*): /g, '$1"$2": ');
  const facts: unknown = JSON.parse(json);
  return facts;
}

describe("the facts lines of a chain and of a function that returns its type parameter (R133)", () => {
  let before: CheckResult | undefined;
  beforeAll(() => {
    before = run();
  });

  it("lists every call of a chain in the first round, each class's method apart", () => {
    if (before === undefined) throw new Error("not run");
    expect(needs(before, "chain")).toEqual([
      "chainkit openChain throws",
      "chainkit Alpha.toBeta throws",
      "chainkit Beta.toGamma throws",
      "chainkit Gamma.finish rejects",
    ]);
  });

  it("the coverage block, pasted, settles every call in one round, and no line of it is warned of", () => {
    if (before === undefined) throw new Error("not run");
    expect(needs(before, "retrieved")).toEqual([
      "chainkit retrieve throws,rejects",
      "chainkit count throws",
    ]);
    const after = run(pasted(before));
    expect((after.unstated ?? []).flatMap((one) => one.needs ?? [])).toEqual([]);
    expect(after.notes?.unmatchedFacts ?? []).toEqual([]);
  });

  it("says why a method of a class the module does not export cannot be named, by the module it is imported from", () => {
    if (before === undefined) throw new Error("not run");
    expect((before.unstated ?? []).flatMap((one) => one.unnamed ?? [])).toEqual([
      {
        name: "hidden().run",
        reason: "no name from `chainkit`, as the project imports it, reaches its declaration",
      },
    ]);
  });

  it("warns of a `rejects` line only for a function that cannot return a promise, never of a `throws` line", () => {
    const facts: PackageFactsConfig = {
      chainkit: {
        retrieve: { rejects: [] },
        count: { rejects: [] },
        "Gamma.finish": { throws: [] },
      },
    };
    const result = run(facts);
    expect(result.notes?.unmatchedFacts).toEqual([
      "`chainkit`'s `count` returns no promise, so the line's `rejects` settles nothing: state what it throws in `throws`",
    ]);
  });
});
