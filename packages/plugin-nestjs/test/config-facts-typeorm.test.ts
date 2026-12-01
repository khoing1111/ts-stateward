import { readFileSync } from "node:fs";
import { check, loadAllRules, parseConfig } from "@stateward/core/internal";
import { expectMessageStandard } from "@stateward/core/testing";
import type { CheckResult, Finding, PackageFactsTable } from "@stateward/core";
import { errors } from "@stateward/plugin-errors";
import { beforeAll, describe, expect, it } from "vitest";
import { nestjs } from "../src/index.js";
import { fixture, shown } from "./helpers.js";

// What TypeORM's calls reject with is not shipped by any pack: a project states it in its config,
// for the TypeORM versions it checked (`"@versions"`). The fixtures install TypeORM 0.3.17.
const RULES = ["nestjs/error-becomes-500", "nestjs/delete-returns-404"];
// R132: by default a package call no `facts` line states is counted apart, not "not checked";
// these tests read the per-route finding and its hint, so they ask for it.
const NOT_CHECKED = {
  "nestjs/error-becomes-500": ["error", { unstatedCalls: "not-checked" }],
} as const;
const text = (file: string): string => readFileSync(file, "utf8");

const ERROR_CLASSES = {
  TypeORMError: { extends: "Error" },
  QueryFailedError: { extends: "TypeORMError" },
  EntityNotFoundError: { extends: "TypeORMError" },
};

function typeormFacts(versions: string | undefined): PackageFactsTable {
  return {
    ...(versions === undefined ? {} : { "@versions": versions }),
    "Repository.findOneByOrFail": { rejects: ["QueryFailedError", "EntityNotFoundError"] },
    "Repository.findOneBy": { rejects: ["QueryFailedError"] },
    "Repository.findBy": { rejects: ["QueryFailedError"] },
    "Repository.save": { rejects: ["QueryFailedError"] },
    "Repository.remove": { rejects: ["QueryFailedError"] },
    "Repository.delete": { rejects: ["QueryFailedError"] },
    ILike: { throws: [] },
    In: { throws: [] },
    Not: { throws: [] },
    ...ERROR_CLASSES,
  };
}

beforeAll(async () => {
  await loadAllRules([errors(), nestjs()]);
});

function run(name: string, facts: Readonly<Record<string, PackageFactsTable>>): CheckResult {
  const dir = fixture(name);
  const parsed = parseConfig(
    {
      preset: "recommended",
      plugins: [errors(), nestjs()],
      addons: RULES,
      rules: NOT_CHECKED,
      facts,
    },
    dir,
  );
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return check({ config: parsed.value, cwd: dir });
}

function ours(result: CheckResult): readonly Finding[] {
  const found = result.findings.filter((one) => RULES.includes(one.ruleId));
  expectMessageStandard(found);
  return found;
}

describe("the config's facts for TypeORM, read by the NestJS error rules", () => {
  it("reads what the calls reject with: a filter catches `QueryFailedError`, `EntityNotFoundError` gives 500", () => {
    const result = run("error500-typeorm", { typeorm: typeormFacts("0.3.17") });
    expect(
      shown(ours(result), text).map(({ kind, at, message }) => ({ kind, at, message })),
    ).toEqual([
      {
        kind: "problem",
        at: "get",
        message:
          "`EntityNotFoundError`, thrown by `service.get()`, reaches `GET /issues/:id` with no HTTP status, so NestJS answers 500 Internal Server Error",
      },
      {
        kind: "problem",
        at: "remove",
        message:
          "`DELETE /issues/:id` can answer 404, but the project's deletes succeed on a missing resource",
      },
    ]);
    expect(result.notes?.factsOutOfRange ?? []).toEqual([]);
  });

  it("without facts, the calls are not checked, and the hint is the facts line for the version that runs", () => {
    const found = ours(run("error500-typeorm", {}));
    expect(found.filter((one) => one.kind === "problem").map((one) => one.message)).toEqual([
      "`DELETE /issues/:id` can answer 404, but the project's deletes succeed on a missing resource",
    ]);
    const unknowns = found.filter((one) => one.kind === "unknown");
    expect(unknowns).toHaveLength(6);
    expect(unknowns.map((one) => one.hint)).toContain(
      'state what it rejects with in the config, for the version the project runs: `facts: { "typeorm": { "@versions": "0.3.17", "Repository.findOneByOrFail": { rejects: ["ErrorClass"] } } }`',
    );
  });

  it("does not apply facts stated for other versions: the calls are not checked, and the config gets a warning", () => {
    const result = run("error500-typeorm", { typeorm: typeormFacts("^1.0.0") });
    const unknowns = ours(result).filter((one) => one.kind === "unknown");
    expect(unknowns.map((one) => one.message)).toContain(
      "not checked: whether `GET /issues/:id` answers 500: `this.issues.findOneByOrFail` (the facts stated for `typeorm` are for `^1.0.0`; the project has `0.3.17`)",
    );
    expect(result.notes?.factsOutOfRange).toEqual([
      "the facts stated for `typeorm` are for `^1.0.0`; the project has `0.3.17`; they are not applied",
    ]);
  });

  it('applies facts without `"@versions"` on every version', () => {
    const result = run("error500-typeorm", { typeorm: typeormFacts(undefined) });
    expect(ours(result).filter((one) => one.kind === "problem")).toHaveLength(2);
  });

  it("gives a MongoDB repository or manager none of `Repository`'s facts for a method it inherits", () => {
    const result = run("error500-typeorm-mongo", {
      typeorm: {
        "@versions": "0.3.17",
        "Repository.save": { rejects: ["QueryFailedError"] },
        "EntityManager.save": { rejects: ["QueryFailedError"] },
        MongoRepository: { inheritedFacts: false },
        MongoEntityManager: { inheritedFacts: false },
        ...ERROR_CLASSES,
      },
    });
    const found = ours(result).filter((one) => one.ruleId === "nestjs/error-becomes-500");
    expect(found.map(({ kind, message }) => ({ kind, message }))).toEqual([
      {
        kind: "unknown",
        message:
          "not checked: whether `POST /audit` answers 500: `this.events.save` (typeorm 0.3.17: its errors are not stated)",
      },
      {
        kind: "unknown",
        message:
          "not checked: whether `POST /audit/own` answers 500: `this.audit.save` (typeorm 0.3.17: its errors are not stated)",
      },
      // TypeORM's source of `MongoEntityManager.save`, read through its relative requires: what
      // it throws itself, never `QueryFailedError` from `EntityManager.save`'s line. Each of its
      // errors is thrown under a condition (`MustBeEntityError`, `NestedSetMultipleRootError`,
      // `SubjectWithoutIdentifierError`), so the route is not checked.
      {
        kind: "unknown",
        message:
          "not checked: whether `POST /audit/manager` answers 500: `this.mongo.save` (typeorm 0.3.17: its errors are not stated)",
      },
      {
        kind: "problem",
        message:
          "`QueryFailedError`, thrown by `service.note()`, reaches `POST /audit/notes` with no HTTP status, so NestJS answers 500 Internal Server Error",
      },
    ]);
  });
});
