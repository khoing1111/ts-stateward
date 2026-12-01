import { describe, expect, it } from "vitest";
import { checkFixture } from "@stateward/core/testing";
import { typeorm } from "../src/index.js";
import { check, checkOutside, fixture, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

function findings(name: string): Shown[] {
  return shown(check(name, "where-condition-dropped"));
}

const CHECK = (name: string) =>
  `check \`${name}\` before the query, or use \`IsNull()\` to match NULL`;

const EMPTY_HINT = [
  "one of",
  "- check its length before the query, and return or throw when it is empty",
  "- or type it `[FindOptionsWhere<Account>, ...FindOptionsWhere<Account>[]]`; a length check does not narrow an array to that type, so build it with a guard:",
  "    const isNonEmpty = <T>(items: T[]): items is [T, ...T[]] =>",
  "      items.length > 0;",
].join("\n");

function empty(message: string): Shown {
  return { kind: "problem", file: "accounts.ts", at: "conditions", message, hint: EMPTY_HINT };
}

function builtOutside(call: string): Shown {
  return {
    kind: "unknown",
    file: "accounts.ts",
    at: "conditions",
    message: `not checked: whether a value in the \`where\` of \`${call}\` can be \`undefined\`: it is built outside the call`,
    hint: "write the `where` as an object literal in the call, or a `const` holding one",
  };
}

function problem(at: string, message: string, name = at): Shown {
  return { kind: "problem", file: "accounts.ts", at, message, hint: CHECK(name) };
}

describe("typeorm/where-condition-dropped: reported", () => {
  it("reports each value that can be undefined or null, with what the call then returns", () => {
    expect(findings("where-flagged")).toEqual([
      problem(
        "maybe.tenant",
        "`maybe.tenant` can be `undefined`, and `find` then ignores it and returns every row",
      ),
      problem(
        "orgId",
        "`orgId` can be `undefined`, and `findOneBy` then ignores it and returns the first row of the table",
      ),
      problem(
        "undefined",
        "`externalId` can be `undefined`, and `findOne` then ignores it and returns the first row of the table",
        "externalId",
      ),
      problem(
        "tenantId",
        "`tenantId` can be `null`, and `count` then ignores it and matches on the other conditions alone",
      ),
      problem(
        "other",
        "`other` can be `undefined`, and `findBy` then ignores it and matches on the other conditions alone",
      ),
      problem(
        "ownerId",
        "`ownerId` can be `undefined`, and `findAndCount` then ignores it and returns every row",
      ),
      problem(
        "tenantId",
        "`tenantId` can be `undefined`, and `exist` then ignores it and returns `true` when the table has any row",
      ),
      problem(
        "externalId",
        "`externalId` can be `undefined`, and `find` then ignores it and returns every row",
      ),
      empty("`conditions` can be empty, and `find` then has no condition and returns every row"),
      builtOutside("this.accounts.find(…)"),
      problem(
        "tenantId",
        "`tenantId` can be `null`, and `findBy` then ignores it and returns every row",
      ),
      empty(
        "`conditions` can be empty, and `findOneBy` then has no condition and returns the first row of the table",
      ),
      builtOutside("manager.findOneBy(…)"),
    ]);
  });

  it("on 0.3.27, reports only what the DataSource's `invalidWhereValuesBehavior` lets through", () => {
    expect(findings("where-0.3.27")).toEqual([
      problem(
        "tenantId",
        "`tenantId` can be `null`, and `find` then ignores it and returns every row",
      ),
    ]);
  });
});

describe("typeorm/where-condition-dropped: severity", () => {
  it("reports an array that can be empty as a warning, a value that can be undefined as an error", () => {
    const severities = check("where-flagged", "where-condition-dropped")
      .filter((finding) => finding.kind === "problem")
      .map((finding) => `${finding.severity} ${finding.message.split(" ")[0] ?? ""}`);
    expect(severities).toContain("warning `conditions`");
    expect(severities).toContain("error `orgId`");
    expect(severities.filter((one) => one.startsWith("warning"))).toEqual([
      "warning `conditions`",
      "warning `conditions`",
    ]);
  });
});

describe("typeorm/where-condition-dropped: not reported", () => {
  it("accepts narrowed values, `IsNull()`, `In()`, array objects left empty, and writes", () => {
    expect(findings("where-correct")).toEqual([]);
  });

  it("on TypeORM 1.0, which throws for such a value, reports only a `where` array that can be empty", () => {
    expect(findings("where-1.0")).toEqual([
      empty("`conditions` can be empty, and `count` then has no condition and counts every row"),
    ]);
  });
});

describe("typeorm/where-condition-dropped: TypeORM 1.x set to ignore", () => {
  it("reports a value the data source's `invalidWhereValuesBehavior` drops again, and not one it throws for", () => {
    expect(findings("where-1.0-ignore")).toEqual([
      {
        kind: "problem",
        file: "accounts.ts",
        at: "maybe.tenant",
        message:
          "`maybe.tenant` can be `undefined`, and `find` then ignores it and returns every row",
        hint: "check `maybe.tenant` before the query, or use `IsNull()` to match NULL",
      },
    ]);
  });
});

describe("typeorm/where-condition-dropped: TypeORM version not known", () => {
  it("does not read `findOne(id)` as an id or as options when nothing says the version", () => {
    const found = checkOutside("typeorm-0.2", "where-condition-dropped", {}).filter((one) =>
      one.message.includes("as an id"),
    );
    expect(found.map((one) => [one.kind, one.message, one.hint])).toContainEqual([
      "unknown",
      "not checked: whether `findOne` reads `id` as an id: the typeorm version is not known",
      "install `typeorm`, or declare its version in package.json",
    ]);
  });
});

describe("typeorm/where-condition-dropped: TypeORM 0.2", () => {
  it("reports an id that can be `undefined`, and not a condition, which 0.2 compares with `NULL`", () => {
    expect(findings("typeorm-0.2")).toEqual([
      {
        kind: "problem",
        file: "users.ts",
        at: "id",
        message:
          "`id` can be `undefined`, and `findOne` then ignores it and returns the first row of the table",
        hint: "check `id` before the query",
      },
    ]);
  });
});

describe("typeorm/where-condition-dropped: not checked", () => {
  it("answers from a declared range only when every version in it agrees", () => {
    const nullish = (dependencies: Record<string, string>): string[] =>
      checkOutside("where-0.3.27", "where-condition-dropped", dependencies)
        .filter((one) => one.kind !== "problem" || one.severity !== "warning")
        .map((one) => `${one.kind}: ${one.message}`);
    const spans = nullish({ typeorm: "^0.3.0" });
    expect(spans.length).toBeGreaterThan(0);
    for (const one of spans) {
      expect(one).toMatch(
        /^unknown: not checked: whether .* ignores .*: package\.json allows `typeorm@\^0\.3\.0`, which spans `>=0\.3\.27`$/,
      );
    }
    // Every 1.x version reads the settings; `null: "ignore"` drops a `null` value again.
    expect(nullish({ typeorm: "^1.0.0" })).toEqual([
      "problem: `tenantId` can be `null`, and `find` then ignores it and returns every row",
    ]);
  });

  it("says what to write for a `where` built elsewhere, a spread and an `any` value", () => {
    expect(findings("where-unread")).toEqual([
      {
        kind: "unknown",
        file: "accounts.ts",
        at: "where",
        message:
          "not checked: whether a value in the `where` of `this.accounts.findBy(…)` can be `undefined`: it is built outside the call",
        hint: "write the `where` as an object literal in the call, or a `const` holding one",
      },
      {
        kind: "unknown",
        file: "accounts.ts",
        at: "...base",
        message:
          "not checked: whether a value in the `where` of `this.accounts.find(…)` can be `undefined`: part of it is spread or computed",
        hint: "write each condition of the `where` as `name: value`",
      },
      builtOutside("this.accounts.find(…)"),
      {
        kind: "unknown",
        file: "accounts.ts",
        at: "tenantId",
        message: "not checked: whether `tenantId` can be `undefined`: it is typed `any`",
        hint: "give `tenantId` a type",
      },
    ]);
  });
});

describe("typeorm/where-condition-dropped: an array checked for no element", () => {
  it("accepts a guard that leaves or a conditional that avoids the query, through `map` and on the `where` array; drops it otherwise", () => {
    const outside = (at: string): Shown => ({ ...builtOutside("accounts.find(…)"), at });
    const filtered = 'externalIds.filter((id) => id !== "").map((externalId) => ({ externalId }))';
    const everyRow = "can be empty, and `find` then has no condition and returns every row";
    expect(findings("where-length")).toEqual([
      // Guarded: `byExternalIds`, `byIdsOrThrow`, `anyOf`; only the values are not checked.
      outside("externalIds.map((externalId) => ({ externalId }))"),
      outside("conditions"),
      outside("conditions"),
      // `filter`, an assignment after the guard, a guard that does not leave: still reported.
      outside(filtered),
      {
        kind: "problem",
        file: "accounts.ts",
        at: filtered,
        message: `the \`where\` array ${everyRow}`,
        hint: EMPTY_HINT,
      },
      empty(`\`conditions\` ${everyRow}`),
      outside("conditions"),
      empty(`\`conditions\` ${everyRow}`),
      outside("conditions"),
      // A conditional whose true branch avoids the query: not reported; the query in the true branch is.
      outside("conditions"),
      empty(`\`conditions\` ${everyRow}`),
      outside("conditions"),
    ]);
  });
});

describe("typeorm/where-condition-dropped: an add-on", () => {
  it("is off under `recommended` until `typeorm/where-condition-dropped` is listed", () => {
    const { findings } = checkFixture(fixture("where-flagged"), [typeorm()]);
    expect(findings.filter((one) => one.ruleId === "typeorm/where-condition-dropped")).toEqual([]);
  });
});
