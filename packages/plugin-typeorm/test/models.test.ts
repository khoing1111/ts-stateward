import { describe, expect, it } from "vitest";
import { checkFixture } from "@stateward/core/testing";
import { typeorm } from "../src/index.js";
import { ADDONS, fixture, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

/** Every finding of the pack over a fixture, with the rule that gave it. */
function all(name: string): (Shown & { rule: string })[] {
  const { findings } = checkFixture(fixture(name), [typeorm()], {}, ADDONS);
  const ours = findings.filter((one) => one.ruleId.startsWith("typeorm/"));
  return shown(ours).map((one, index) => ({ rule: ours[index]?.ruleId ?? "", ...one }));
}

describe("typeorm: MongoDB code", () => {
  it("gets no SQL rule: a MongoDB repository or manager is read from its type, though it inherits `save` and `find`", () => {
    expect(all("models-mongo")).toEqual([]);
  });
});

describe("typeorm: the entity from the type argument's symbol", () => {
  it("reads the entity of a custom and a generic repository, and guesses no key for an interface", () => {
    expect(all("models-entity")).toEqual([
      {
        rule: "typeorm/unstable-page-order",
        kind: "problem",
        file: "queries.ts",
        at: "take",
        message:
          "`take` without `order` returns rows in no fixed order, so pages can repeat or skip rows",
        hint: 'add `order`, ending with a unique column: `order: { uuid: "DESC" }`',
      },
      {
        rule: "typeorm/unstable-page-order",
        kind: "problem",
        file: "queries.ts",
        at: "name",
        message:
          "the page order ends with `name`, which is not unique, so rows with the same value can repeat across pages",
        hint: 'add the primary key last: `order: { name: "ASC", uuid: "ASC" }`',
      },
      {
        rule: "typeorm/unstable-page-order",
        kind: "problem",
        file: "queries.ts",
        at: "take",
        message:
          "`take` without `order` returns rows in no fixed order, so pages can repeat or skip rows",
        hint: "add `order`, ending with a unique column such as the primary key",
      },
      {
        rule: "typeorm/unstable-page-order",
        kind: "unknown",
        file: "queries.ts",
        at: "name",
        message: "not checked: whether `name` is unique: the columns of `Shape` cannot be read",
        hint: "declare the entity in the project with literal decorator options",
      },
    ]);
  });
});

describe("typeorm: one driver per data source", () => {
  it("judges each entity by the driver of the data source that lists it", () => {
    expect(all("models-sources")).toEqual([
      {
        rule: "typeorm/timestamp-without-time-zone",
        kind: "unknown",
        file: "data-sources.ts",
        at: 'new DataSource({ type: "mysql", entities: [Log] })',
        message:
          "not checked: whether 1 `timestamp` column keeps its time zone: the data source is `mysql`, not PostgreSQL",
        hint: 'turn the rule off for this project: `"typeorm/timestamp-without-time-zone": "off"`',
      },
      {
        rule: "typeorm/timestamp-without-time-zone",
        kind: "problem",
        file: "entities.ts",
        at: "CreateDateColumn",
        message:
          "`createdAt` is `timestamp`, so its value shifts with the time zone of the process that reads it",
        hint: 'use `type: "timestamptz"`; if local time is meant, declare it: `implements LocalTimestamp<"createdAt">`, or write `"timestamp without time zone"`',
      },
      {
        rule: "typeorm/upsert-without-unique-constraint",
        kind: "problem",
        file: "writes.ts",
        at: "upsert",
        message:
          "`upsert` on `[code]` has no unique constraint on `code` to match, so PostgreSQL rejects it (error 42P10)",
        hint: 'add `@Unique(["code"])` to `Event`, or a unique index in a migration',
      },
      {
        rule: "typeorm/upsert-without-unique-constraint",
        kind: "unknown",
        file: "writes.ts",
        at: "upsert",
        message:
          "not checked: whether the conflict target is unique: the data source is `mysql`, not PostgreSQL",
        hint: 'turn the rule off for this project: `"typeorm/upsert-without-unique-constraint": "off"`',
      },
    ]);
  });
});

describe("typeorm: `this`, `extend` and MongoDB custom repositories", () => {
  it("reads the entity through `this` and `extend`, and gives a MongoDB repository or manager no SQL rule", () => {
    const upsert = {
      rule: "typeorm/upsert-without-unique-constraint",
      kind: "problem" as const,
      file: "repositories.ts",
      at: "upsert",
      message:
        "`upsert` on `[name]` has no unique constraint on `name` to match, so PostgreSQL rejects it (error 42P10)",
      hint: 'add `@Unique(["name"])` to `Event`, or a unique index in a migration',
    };
    expect(all("models-custom")).toEqual([upsert, upsert]);
  });
});

describe("typeorm: named connections and entities given as paths", () => {
  it("maps an entity to the connection `forFeature` or `@InjectRepository` names, and says when paths hide it", () => {
    expect(all("models-named")).toEqual([
      {
        rule: "typeorm/upsert-without-unique-constraint",
        kind: "problem",
        file: "app.module.ts",
        at: "upsert",
        message:
          "`upsert` on `[code]` has no unique constraint on `code` to match, so PostgreSQL rejects it (error 42P10)",
        hint: 'add `@Unique(["code"])` to `Event`, or a unique index in a migration',
      },
      {
        rule: "typeorm/upsert-without-unique-constraint",
        kind: "unknown",
        file: "app.module.ts",
        at: "upsert",
        message:
          "not checked: whether the conflict target is unique: the data source is `mysql`, not PostgreSQL",
        hint: 'turn the rule off for this project: `"typeorm/upsert-without-unique-constraint": "off"`',
      },
      {
        rule: "typeorm/upsert-without-unique-constraint",
        kind: "unknown",
        file: "app.module.ts",
        at: "upsert",
        message:
          "not checked: whether the conflict target is unique: the project's data sources use `postgres` and `mysql`, and one lists its entities as paths",
        hint: "list the entity classes in `entities`",
      },
    ]);
  });
});
