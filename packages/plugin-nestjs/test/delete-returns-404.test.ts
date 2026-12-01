import { readFileSync } from "node:fs";
import { loadAllRules, parseConfig } from "@stateward/core/internal";
import { checkFixture, expectMessageStandard } from "@stateward/core/testing";
import type { Finding } from "@stateward/core";
import { errors } from "@stateward/plugin-errors";
import { beforeAll, describe, expect, it } from "vitest";
import { nestjs } from "../src/index.js";
import { fixture, relatedOf, shown } from "./helpers.js";

const RULE = "nestjs/delete-returns-404";
const text = (file: string): string => readFileSync(file, "utf8");

beforeAll(async () => {
  await loadAllRules([errors()]);
});

function findingsOf(addon = true): readonly Finding[] {
  const { findings } = checkFixture(
    fixture("delete-404"),
    [errors(), nestjs()],
    {},
    addon ? ["nestjs/delete-returns-404"] : [],
  );
  const ours = findings.filter((one) => one.ruleId === RULE);
  expectMessageStandard(ours);
  return ours;
}

const FIX =
  "answer success when the resource is missing: remove the check that throws `NotFoundException`";

describe("nestjs/delete-returns-404", () => {
  it("with the add-on on, reports a delete route that certainly throws a 404", () => {
    const found = findingsOf();
    const problems = found.filter((one) => one.kind === "problem");
    expect(shown(problems, text).map(({ at, message, hint }) => ({ at, message, hint }))).toEqual(
      ["remove", "clear", "unlabel"].map((at, index) => ({
        at,
        message: `\`DELETE /issues/:id${["", "/comments", "/labels"][index] ?? ""}\` can answer 404, but the project's deletes succeed on a missing resource`,
        hint: FIX,
      })),
    );
    // The note names where the 404 comes from: a call of the project, or the `throw` itself.
    const [remove, clear] = problems;
    expect(remove === undefined ? [] : relatedOf(remove, text)).toEqual([
      {
        file: "app.ts",
        at: "this.service.remove(id)",
        message: "`service.remove()` can throw `IssueMissingError`",
      },
    ]);
    expect(clear === undefined ? [] : relatedOf(clear, text)).toEqual([
      {
        file: "app.ts",
        at: "throw new NotFoundException();",
        message: "`NotFoundException` is thrown here",
      },
    ]);
  });

  it("says what is not checked: a status it cannot read, a call it cannot follow", () => {
    const unknowns = shown(
      findingsOf().filter((one) => one.kind === "unknown"),
      text,
    ).map(({ at, message }) => ({ at, message }));
    expect(unknowns).toEqual([
      {
        at: "unwatch",
        message:
          "not checked: whether `DELETE /issues/:id/watchers` can answer 404: `HttpException` is thrown with a status stateward does not read",
      },
      {
        at: "archive",
        message:
          "not checked: whether `DELETE /issues/:id/ledger` can answer 404: `post` (ledger-client: its errors are not stated)",
      },
    ]);
  });

  it("is off until the add-on is turned on", () => {
    expect(findingsOf(false)).toEqual([]);
  });

  it("refuses the removed `whenMissing` option, naming it", () => {
    const parsed = parseConfig(
      {
        plugins: [errors(), nestjs()],
        addons: ["nestjs/delete-returns-404"],
        rules: { [RULE]: ["error", { whenMissing: "succeeds" }] },
      },
      fixture("delete-404"),
    );
    expect(parsed.ok ? [] : parsed.errors).toEqual([
      expect.stringContaining('takes no options, got "whenMissing"'),
    ]);
  });
});

describe("nestjs: a call met for two reasons is named once", () => {
  it("names `new E` once, for `const E = NotFoundException; throw new E()`", () => {
    const { findings } = checkFixture(fixture("throw-alias"), [errors(), nestjs()], {}, [
      RULE,
      "nestjs/error-becomes-500",
    ]);
    expectMessageStandard(findings);
    expect(findings.map((one) => [one.ruleId, one.message])).toEqual([
      [
        RULE,
        "not checked: whether `DELETE /items/:id` can answer 404: `new E` (a thrown value of unknown class)",
      ],
      [
        "nestjs/error-becomes-500",
        "not checked: whether `DELETE /items/:id` answers 500: `new E` (a thrown value of unknown class)",
      ],
      [
        "nestjs/error-becomes-500",
        "not checked: whether `GET /items/:id` answers 500: `new E` (a thrown value of unknown class)",
      ],
    ]);
  });
});
