import { describe, expect, it } from "vitest";
import { check, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

function findings(name: string): Shown[] {
  return shown(check(name, "limit-counts-joined-rows"));
}

function problem(at: string, message: string, hint: string): Shown {
  return { kind: "problem", file: "queries.ts", at, message, hint };
}

function unknown(at: string, message: string, hint: string): Shown {
  return { kind: "unknown", file: "queries.ts", at, message: `not checked: ${message}`, hint };
}

describe("typeorm/limit-counts-joined-rows: reported", () => {
  it("reports `limit` and `offset` on builders that join a one-to-many or many-to-many relation, selected or not", () => {
    expect(findings("limit-flagged")).toEqual([
      problem(
        "limit",
        "`.limit(10)` counts joined rows, so one `User` with 5 `orders` uses 5 of the 10",
        "use `.take(10)` and `.skip(…)`, which page by `User`",
      ),
      problem(
        "offset",
        "`.offset(20)` counts joined rows, so one `User` with 5 `orders` uses 5 of the 20",
        "use `.take(…)` and `.skip(20)`, which page by `User`",
      ),
      problem(
        "limit",
        "`.limit(pageSize)` counts joined rows, so one `User` with 5 `orders` uses 5 of `pageSize`",
        "use `.take(pageSize)` and `.skip(start)`, which page by `User`",
      ),
      problem(
        "limit",
        "`.limit(3)` counts joined rows, so one `User` with 2 `roles` uses 2 of the 3",
        "use `.take(3)` and `.skip(…)`, which page by `User`",
      ),
      problem(
        "limit",
        "`.limit(20)` counts joined rows, so one `Order` with 5 `items` uses 5 of the 20",
        "use `.take(20)` and `.skip(…)`, which page by `Order`",
      ),
      problem(
        "limit",
        "`.limit(3)` counts joined rows, so one `User` with 2 `orders` uses 2 of the 3",
        "use `.take(3)` and `.skip(…)`, which page by `User`",
      ),
      problem(
        "limit",
        "`.limit(1)` counts joined rows, so the `User` it returns has only 1 of its `orders`",
        "use `.take(1)` and `.skip(…)`, which page by `User`",
      ),
    ]);
  });

  it("points at the join to a list", () => {
    const [first] = check("limit-flagged", "limit-counts-joined-rows");
    expect(first?.kind === "problem" ? first.related.map((r) => r.message) : []).toEqual([
      "`user.orders` joins a list",
    ]);
  });
});

describe("typeorm/limit-counts-joined-rows: not reported", () => {
  it("accepts many-to-one and one-to-one joins, `take` and `skip`, raw reads, and builders without a join", () => {
    expect(findings("limit-correct")).toEqual([]);
  });
});

describe("typeorm/limit-counts-joined-rows: not checked", () => {
  it("says how to make a join that is not a literal, and a builder from another function, checkable", () => {
    expect(findings("limit-unread")).toEqual([
      unknown(
        "relation",
        "whether `.limit(10)` counts joined rows: a join is not a string literal",
        'write the join\'s path as a string literal of the alias and the relation: `"user.…"`',
      ),
      unknown(
        "limit",
        "whether `.limit(10)` counts joined rows: the builder is created in another function",
        "page with `.take(…)` and `.skip(…)`, which count entities, when the query joins a list",
      ),
    ]);
  });
});
