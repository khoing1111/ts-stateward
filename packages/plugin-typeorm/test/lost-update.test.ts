import { describe, expect, it } from "vitest";
import { checkFixture } from "@stateward/core/testing";
import { typeorm } from "../src/index.js";
import { check, fixture, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

function findings(name: string): Shown[] {
  return shown(check(name, "lost-update"));
}

function problem(at: string, declare: boolean, numeric = true): Shown {
  const [, column = ""] = at.split(".");
  const lines = [
    "lock the row, or update in one statement",
    '    findOne({ where, lock: { mode: "pessimistic_write" } }) // in a transaction',
    numeric ? `    increment({ id }, "${column}", amount)` : `    update({ id }, { ${column} })`,
    ...(declare ? [`    implements LastWriteWins<"${column}"> // if the last write may win`] : []),
  ];
  return {
    kind: "problem",
    file: "accounts.ts",
    at,
    message: `\`${at}\` is read, changed and saved without a lock, so a concurrent request can overwrite the update`,
    hint: lines.join("\n"),
  };
}

describe("typeorm/lost-update: reported", () => {
  it("reports columns changed from their loaded value and saved without a lock, as warnings; `increment` only for a number added to or taken from", () => {
    expect(findings("lost-flagged")).toEqual([
      problem("account.balance", true),
      problem("account.balance", true),
      problem("account.visits", true),
      problem("account.tags", true, false),
      problem("account.tags", true, false),
      problem("account.balance", true, false),
      problem("article.likes", false),
      problem("account.balance", true),
    ]);
    expect(
      check("lost-flagged", "lost-update").map((one) =>
        one.kind === "problem" ? one.severity : one.kind,
      ),
    ).toEqual(Array.from({ length: 8 }, () => "warning"));
  });

  it("points at the load and the save", () => {
    const [first] = check("lost-flagged", "lost-update");
    expect(first?.kind === "problem" ? first.related.map((r) => r.message) : []).toEqual([
      "`account` is loaded here without a lock",
      "`Account` is saved here",
    ]);
  });
});

describe("typeorm/lost-update: not reported", () => {
  it("accepts locked loads, strict transactions, one-statement updates, values not computed from the old one, unsaved changes and declared columns", () => {
    expect(findings("lost-correct")).toEqual([]);
  });

  it("leaves a versioned entity's save to typeorm/write-ignores-version-column", () => {
    expect(
      shown(check("lost-correct", "write-ignores-version-column")).map((one) => one.at),
    ).toEqual(["save", "save"]);
  });

  it("reports a change under an optimistic lock, which compares the version at the load only, when the version rule is off", () => {
    const { findings: all } = checkFixture(
      fixture("lost-correct"),
      [typeorm()],
      { "typeorm/write-ignores-version-column": "off" },
      ["typeorm/lost-update"],
    );
    const found = all.filter((one) => one.ruleId === "typeorm/lost-update");
    expect(shown(found).map((one) => [one.at, one.message])).toEqual([
      [
        "order.total",
        "`order.total` is read, changed and saved under an optimistic lock, which compares the version only at the load, so a concurrent request can overwrite the update",
      ],
      [
        "order.total",
        "`order.total` is read, changed and saved without a lock, so a concurrent request can overwrite the update",
      ],
    ]);
  });
});

describe("typeorm/lost-update: not checked", () => {
  it("says how to write a lock that is not a literal", () => {
    expect(findings("lost-unread")).toEqual([
      {
        kind: "unknown",
        file: "accounts.ts",
        at: "account.balance",
        message:
          "not checked: whether `account.balance` can lose an update: the `lock` of `manager.findOneOrFail(…)` is not an object literal",
        hint: 'write `lock` as an object literal in the options of the load: `lock: { mode: "pessimistic_write" }`',
      },
    ]);
  });
});

describe("typeorm/lost-update: a lock that does not stop a concurrent save", () => {
  it("reports a load under `for_key_share`, which keeps only the key from changing", () => {
    expect(findings("lost-key-share")).toEqual([
      {
        kind: "problem",
        file: "accounts.ts",
        at: "account.balance",
        message:
          "`account.balance` is read, changed and saved under a `for_key_share` lock, so a concurrent save can overwrite the update",
        hint: [
          "lock the row, or update in one statement",
          '    findOne({ where, lock: { mode: "pessimistic_write" } }) // in a transaction',
          '    increment({ id }, "balance", amount)',
          '    implements LastWriteWins<"balance"> // if the last write may win',
        ].join("\n"),
      },
    ]);
  });
});
