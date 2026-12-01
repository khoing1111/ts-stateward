import { describe, expect, it } from "vitest";
import { check, checkOutside, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

function findings(name: string): Shown[] {
  return shown(check(name, "relation-not-loaded"));
}

function problem(at: string, method: string, hint: string): Shown {
  const read = at.replace("?", "");
  const [, relation = ""] = read.split(".");
  return {
    kind: "problem",
    file: "users.ts",
    at,
    message: `\`${read}\` is read but \`${method}\` did not load \`${relation}\`, so it is \`undefined\``,
    hint: `load it: ${hint}`,
  };
}

function unknown(at: string, why: string, hint: string): Shown {
  return {
    kind: "unknown",
    file: "users.ts",
    at,
    message: `not checked: whether \`${at}\` is loaded: ${why}`,
    hint,
  };
}

const OPTIONS_HINT = "write the options as an object literal in the call, with `relations` in it";

describe("typeorm/relation-not-loaded: TypeORM 0.2", () => {
  it("reads `findOne(id)` as loading no relation, and the options after the id", () => {
    expect(findings("typeorm-0.2")).toEqual([
      problem("user.favorites", "findOne", '`findOne(id, { relations: ["favorites"] })`'),
    ]);
  });
});

describe("typeorm/relation-not-loaded: TypeORM version not known", () => {
  const found = (dependencies: Record<string, string>): string[] =>
    checkOutside("typeorm-0.2", "relation-not-loaded", dependencies).map(
      (one) => `${one.kind}: ${one.message}`,
    );

  it("does not read `findOne(id)` as either API when nothing says the version", () => {
    expect(found({})).toEqual(
      Array<string>(2).fill(
        "unknown: not checked: whether `user.favorites` is loaded: the typeorm version is not known",
      ),
    );
  });

  it("reads the 0.2 API from a declared range all before 0.3, and not from one that spans it", () => {
    expect(found({ typeorm: "^0.2.24" })).toEqual([
      "problem: `user.favorites` is read but `findOne` did not load `favorites`, so it is `undefined`",
    ]);
    expect(found({ typeorm: ">=0.2 <0.4" })).toEqual(
      Array<string>(2).fill(
        "unknown: not checked: whether `user.favorites` is loaded: package.json allows `typeorm@>=0.2 <0.4`, which spans `<0.3.0`",
      ),
    );
  });
});

describe("typeorm/relation-not-loaded: reported", () => {
  it("reports relation reads on entities loaded without them, once per relation, with the fix for the load used", () => {
    expect(findings("relation-flagged")).toEqual([
      problem(
        "user.orders",
        "findOneByOrFail",
        "`findOneOrFail({ where: { id }, relations: { orders: true } })`",
      ),
      problem(
        "user.orders",
        "findOne",
        "add `relations: { orders: true }` to the options of `findOne`",
      ),
      problem("user.orders", "find", "add `relations: { orders: true }` to the options of `find`"),
      problem("user.profile", "getOneOrFail", '`.leftJoinAndSelect("user.profile", "profile")`'),
      problem(
        "user.profile",
        "findOneOrFail",
        "add `relations: { profile: true }` to the options of `findOneOrFail`",
      ),
      problem(
        "user.roles",
        "findOneByOrFail",
        "`findOneOrFail(User, { where: { id }, relations: { roles: true } })`",
      ),
      problem(
        "user.roles",
        "findBy",
        '`find({ where: { name: "admin" }, relations: { roles: true } })`',
      ),
      problem(
        "user?.orders",
        "findOneBy",
        "`findOne({ where: { id }, relations: { orders: true } })`",
      ),
    ]);
  });

  it("points at the load", () => {
    const [first] = check("relation-flagged", "relation-not-loaded");
    expect(first?.kind === "problem" ? first.related.map((r) => r.message) : []).toEqual([
      "`user` is loaded here",
    ]);
  });
});

describe("typeorm/relation-not-loaded: not reported", () => {
  it("accepts `relations`, `join`, query builder joins and mapped joins, relation ids, eager, lazy and optional relations, `?.` after the relation and assigned relations", () => {
    expect(findings("relation-correct")).toEqual([]);
  });
});

describe("typeorm/relation-not-loaded: not checked", () => {
  it("says how to make unread options, entities from another function and passed builders checkable", () => {
    expect(findings("relation-unread")).toEqual([
      unknown(
        "user.orders",
        "the `relations` of `findOneOrFail` are not written in the call",
        "write `relations` as an object literal in the call: `relations: { orders: true }`",
      ),
      unknown(
        "user.orders",
        "the options of `findOneOrFail` are built outside the call",
        OPTIONS_HINT,
      ),
      unknown(
        "user.orders",
        "`user` comes from another function",
        "load it in the function that reads it, with `relations: { orders: true }`",
      ),
      unknown(
        "user.roles",
        "`user` comes from another function",
        "load it in the function that reads it, with `relations: { roles: true }`",
      ),
      unknown("user.orders", "the options of `findOneOrFail` are spread", OPTIONS_HINT),
      unknown(
        "user.orders",
        "the query builder is passed to `withFilters`",
        'join it in the function that loads it: `.leftJoinAndSelect("user.orders", "orders")`',
      ),
    ]);
  });
});
