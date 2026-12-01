import { describe, expect, it } from "vitest";
import { checkFixture } from "@stateward/core/testing";
import { typeorm } from "../src/index.js";
import { check, fixture, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

function findings(name: string): Shown[] {
  return shown(check(name, "unstable-page-order"));
}

function problem(at: string, message: string, hint: string): Shown {
  return { kind: "problem", file: "queries.ts", at, message, hint };
}

const NO_ORDER = (paging: string, verb: string) =>
  `${paging} without \`order\` ${verb} rows in no fixed order, so pages can repeat or skip rows`;
const ADD_ORDER = 'add `order`, ending with a unique column: `order: { id: "DESC" }`';
const NOT_UNIQUE = (column: string) =>
  `the page order ends with \`${column}\`, which is not unique, so rows with the same value can repeat across pages`;

describe("typeorm/unstable-page-order: reported", () => {
  it("reports pages with no order and orders that do not end with a unique column", () => {
    expect(findings("page-flagged")).toEqual([
      problem("take", NO_ORDER("`take`", "returns"), ADD_ORDER),
      problem("skip", NO_ORDER("`take` and `skip`", "return"), ADD_ORDER),
      problem(
        "limit",
        "`limit` without `orderBy` returns rows in no fixed order, so pages can repeat or skip rows",
        'add `orderBy`, ending with a unique column: `.orderBy("account.id", "DESC")`',
      ),
      problem(
        "createdAt",
        NOT_UNIQUE("createdAt"),
        'add the primary key last: `order: { createdAt: "DESC", id: "DESC" }`',
      ),
      problem(
        '"account.createdAt"',
        NOT_UNIQUE("account.createdAt"),
        'add the primary key last: `.addOrderBy("account.id", "DESC")`',
      ),
      problem(
        "name",
        NOT_UNIQUE("name"),
        'add the primary key last: `order: { name: "ASC", id: "ASC" }`',
      ),
      problem(
        '"account.createdAt"',
        NOT_UNIQUE("account.createdAt"),
        'add the primary key last: `.addOrderBy("account.id", "DESC")`',
      ),
      problem(
        "name",
        NOT_UNIQUE("name"),
        'add the primary key last: `order: { name: "ASC", id: "ASC" }`',
      ),
      problem(
        "name",
        NOT_UNIQUE("name"),
        'add the primary key last: `order: { name: "ASC", id: "ASC" }`',
      ),
      problem(
        "name",
        NOT_UNIQUE("name"),
        'add the primary key last: `order: { name: "ASC", id: "ASC" }`',
      ),
      problem(
        "name",
        NOT_UNIQUE("name"),
        'add the primary key last: `order: { name: "ASC", id: "ASC" }`',
      ),
    ]);
  });
});

describe("typeorm/unstable-page-order: not reported", () => {
  it("accepts an order ending in the primary key, a unique column or a whole unique constraint", () => {
    expect(findings("page-correct")).toEqual([]);
  });
});

describe("typeorm/unstable-page-order: not checked", () => {
  it("says what to write for options built elsewhere, a builder from or passed to a function", () => {
    expect(findings("page-unread")).toEqual([
      {
        kind: "unknown",
        file: "queries.ts",
        at: "options",
        message:
          "not checked: whether `accounts.find(…)` returns pages in a fixed order: its options are built outside the call",
        hint: "write the options as an object literal in the call, or a `const` holding one",
      },
      {
        kind: "unknown",
        file: "queries.ts",
        at: "skip",
        message:
          "not checked: whether `qb` returns pages in a fixed order: it is built in another function",
        hint: "add `orderBy` in the function that adds the page, ending with a unique column",
      },
      {
        kind: "unknown",
        file: "queries.ts",
        at: "limit",
        message:
          "not checked: whether `qb` returns pages in a fixed order: it is passed to `paginate`",
        hint: "add `orderBy` before passing it, ending with a unique column",
      },
      {
        kind: "unknown",
        file: "queries.ts",
        at: "column",
        message:
          "not checked: whether the page order is unique: the `orderBy` column is not a string literal",
        hint: 'write the column as a string literal: `.addOrderBy("account.id", "DESC")`',
      },
    ]);
  });
});

describe("typeorm/unstable-page-order: an add-on", () => {
  it("is off under `recommended` until `typeorm/unstable-page-order` is listed", () => {
    const { findings } = checkFixture(fixture("page-flagged"), [typeorm()]);
    expect(findings.filter((one) => one.ruleId === "typeorm/unstable-page-order")).toEqual([]);
  });
});
