import { describe, expect, it } from "vitest";
import { check, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

function findings(name: string): Shown[] {
  return shown(check(name, "query-in-loop"));
}

function problem(at: string, query: string, item: string, oneQuery: string): Shown {
  return {
    kind: "problem",
    file: "orders.ts",
    at,
    message: `\`${query}\` runs once per \`${item}\` (N+1 queries)`,
    hint: oneQuery.startsWith("count")
      ? oneQuery
      : `    ${oneQuery}`.length <= 100
        ? `load them in one query, or join the relation\n    ${oneQuery}`
        : `load them in one query: \`${oneQuery}\`, or join the relation`,
  };
}

const COUNT_BY_USER =
  'count them in one query with a query builder\n    .where("userId IN (:...ids)").groupBy("userId")';

const BY_USER = "this.orders.findBy({ userId: In(users.map((user) => user.id)) })";

describe("typeorm/query-in-loop: reported", () => {
  it("reports reads filtered by each row of another query's result, awaited or not, as warnings", () => {
    expect(findings("loop-flagged")).toEqual([
      problem("findBy", "this.orders.findBy", "user", BY_USER),
      problem(
        "findOne",
        "this.orders.findOne",
        "user",
        'this.orders.find({ where: { userId: In(users.map((user) => user.id)), status: "open" } })',
      ),
      problem("countBy", "this.orders.countBy", "user", COUNT_BY_USER),
      problem(
        "findOneBy",
        "this.manager.findOneBy",
        "user",
        "this.manager.findBy(Order, { id: In(users.map((user) => user.lastOrderId)) })",
      ),
      problem("findBy", "this.orders.findBy", "users[i]", BY_USER),
      problem(
        "getMany",
        "this.orders.createQueryBuilder(…).getMany",
        "user",
        '.where("order.userId IN (:...userId)", { userId: users.map((user) => user.id) })',
      ),
      problem("findBy", "this.orders.findBy", "user", BY_USER),
      problem(
        "find",
        "this.orders.find",
        "user",
        'this.orders.find({ where: { userId: In(users.map((user) => user.id)) }, order: { id: "DESC" }, take: 10 })',
      ),
      problem("exist", "this.orders.exist", "user", COUNT_BY_USER),
    ]);
    expect(
      check("loop-flagged", "query-in-loop").map((one) =>
        one.kind === "problem" ? one.severity : one.kind,
      ),
    ).toEqual(Array.from({ length: 9 }, () => "warning"));
  });

  it("points at the query whose rows the loop goes over", () => {
    const [first] = check("loop-flagged", "query-in-loop");
    expect(first?.kind === "problem" ? first.related.map((r) => r.message) : []).toEqual([
      "`users` is loaded here",
    ]);
  });
});

describe("typeorm/query-in-loop: not reported", () => {
  it("accepts one query with `In`, writes, loops over other lists, helpers and unfiltered queries", () => {
    expect(findings("loop-correct")).toEqual([]);
  });
});
