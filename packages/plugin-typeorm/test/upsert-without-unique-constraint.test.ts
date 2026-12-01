import { describe, expect, it } from "vitest";
import { uniqueSetsIn } from "../src/sql.js";
import { check, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

function findings(name: string): Shown[] {
  return shown(check(name, "upsert-without-unique-constraint"));
}

function needsUnique(at: string, written: string, columns: string, properties: string): Shown {
  return {
    kind: "problem",
    file: "users.ts",
    at,
    message: `\`${at}\` on \`[${written}]\` has no unique constraint on \`${columns}\` to match, so PostgreSQL rejects it (error 42P10)`,
    hint: `add \`@Unique([${properties}])\` to \`User\`, or a unique index in a migration`,
  };
}

function unknown(at: string, message: string, hint: string): Shown {
  return { kind: "unknown", file: "users.ts", at, message: `not checked: ${message}`, hint };
}

describe("typeorm/upsert-without-unique-constraint: reported", () => {
  it("reports conflict columns no unique constraint covers exactly, and property names in `orUpdate`", () => {
    expect(findings("upsert-flagged")).toEqual([
      needsUnique("upsert", "email", "email", '"email"'),
      needsUnique(
        "upsert",
        "tenantId, email, balance",
        "tenant_id, email, balance",
        '"tenantId", "email", "balance"',
      ),
      needsUnique("upsert", "orgId", "org_id", '"orgId"'),
      {
        kind: "problem",
        file: "users.ts",
        at: '"tenantId"',
        message:
          "`orUpdate` names the property `tenantId`; PostgreSQL needs the column name `tenant_id` (error 42703)",
        hint: 'use `"tenant_id"`',
      },
      needsUnique("orUpdate", "email", "email", '"email"'),
    ]);
  });
});

describe("typeorm/upsert-without-unique-constraint: not reported", () => {
  it("accepts keys, unique columns, unique indexes in any order, one-to-one join columns, column names and constraints from migrations", () => {
    expect(findings("upsert-correct")).toEqual([]);
  });

  it("reads the unique sets of the SQL a migration writes", () => {
    expect(
      uniqueSetsIn(
        'CREATE TABLE "labels" ("id" SERIAL NOT NULL, "code" text, CONSTRAINT "UQ" UNIQUE ("code", "kind"), CONSTRAINT "PK" PRIMARY KEY ("id"))',
      ),
    ).toEqual([
      { table: "labels", columns: ["code", "kind"] },
      { table: "labels", columns: ["id"] },
    ]);
    expect(
      uniqueSetsIn('CREATE UNIQUE INDEX IF NOT EXISTS "IDX" ON "public"."users" ("email")'),
    ).toEqual([{ table: "users", columns: ["email"] }]);
    expect(uniqueSetsIn('CREATE INDEX "IDX" ON "users" ("email")')).toEqual([]);
    expect(
      uniqueSetsIn(
        'CREATE TABLE "colors" ("id" SERIAL NOT NULL PRIMARY KEY, "code" text UNIQUE, "hex" numeric(6, 0))',
      ),
    ).toEqual([
      { table: "colors", columns: ["id"] },
      { table: "colors", columns: ["code"] },
    ]);
  });
});

describe("typeorm/upsert-without-unique-constraint: not checked", () => {
  it("says how to make conflict paths, targets and columns that are not read checkable", () => {
    expect(findings("upsert-unread")).toEqual([
      unknown(
        "upsert",
        "whether `upsert` has a unique constraint to update on: its conflict paths are not literals",
        'write the conflict paths as an array of strings in the call: `["email"]`',
      ),
      unknown(
        "orUpdate",
        "whether `orUpdate` has a unique constraint to update on: its conflict target is not a literal",
        'write the conflict target as an array of column names in the call: `["email"]`',
      ),
      unknown(
        "orUpdate",
        "whether `orUpdate` on `[tenant, email]` has a unique constraint: `tenant` is not a column `User` declares",
        "write the column's database name, as its `name` option gives it",
      ),
    ]);
  });

  it("does not report what a migration it cannot read may declare", () => {
    expect(findings("upsert-migration-unread")).toEqual([
      unknown(
        "upsert",
        "whether `upsert` on `[email]` has a unique constraint: a migration changes the schema without SQL text",
        "declare the constraint on the entity with `@Unique([...])`, or write the migration's SQL as string literals",
      ),
    ]);
  });

  it("does not report when the data source's migrations are outside the project", () => {
    expect(findings("upsert-migrations-elsewhere")).toEqual([
      unknown(
        "upsert",
        "whether `upsert` on `[email]` has a unique constraint: its migrations are not in the project",
        "declare the constraint on the entity with `@Unique([...])`",
      ),
    ]);
  });

  it("does not judge another database", () => {
    const unread = {
      kind: "unknown",
      file: "users.ts",
      message:
        "not checked: whether the conflict target is unique: the data source is `mysql`, not PostgreSQL",
      hint: 'turn the rule off for this project: `"typeorm/upsert-without-unique-constraint": "off"`',
    };
    expect(findings("upsert-mysql")).toEqual(
      ["upsert", "upsert", "upsert", '"tenantId"', "orUpdate"].map((at) => ({ ...unread, at })),
    );
  });
});

describe("typeorm/upsert-without-unique-constraint: a driver that is not read", () => {
  it("does not judge an upsert when its data source's `type` is not a literal", () => {
    expect(shown(check("upsert-type-unread", "upsert-without-unique-constraint"))).toEqual([
      {
        kind: "unknown",
        file: "users.ts",
        at: "upsert",
        message:
          "not checked: whether the conflict target is unique: the options of the data source are spread",
        hint: "write `type` as a literal in the data source options",
      },
    ]);
  });
});
