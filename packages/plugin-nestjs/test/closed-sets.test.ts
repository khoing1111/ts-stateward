import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkFixture, expectMessageStandard } from "@stateward/core/testing";
import type { RuleConfig } from "@stateward/core";
import { nestjs } from "../src/index.js";
import { fixture } from "./helpers.js";

const RULE = "nestjs/validator-type-mismatch";

function findings(
  closedSets?: boolean,
): { kind: string; at: string; message: string; hint: string }[] {
  const config: RuleConfig = closedSets === undefined ? "error" : ["error", { closedSets }];
  const { findings: all } = checkFixture(fixture("closed-sets"), [nestjs()], { [RULE]: config });
  const ours = all.filter((finding) => finding.ruleId === RULE);
  expectMessageStandard(ours);
  return ours.map((finding) => ({
    kind: finding.kind,
    at: readFileSync(finding.location.file, "utf8").slice(
      finding.location.start,
      finding.location.end,
    ),
    message: finding.message,
    hint: finding.hint,
  }));
}

/** What the rule reports without the option: a list that differs from a union, a list not read. */
const ALWAYS = [
  {
    kind: "problem",
    at: "level",
    message: '`level` accepts `"urgent"`, but its type is `"low" | "high"`',
    hint: 'use `@IsIn(["high", "low"])`',
  },
];

describe("nestjs/validator-type-mismatch: closedSets", () => {
  it("is off by default: a closed set typed `string` is not reported", () => {
    const found = findings();
    expect(found.filter((one) => one.kind === "problem")).toEqual(ALWAYS);
    expect(findings(false)).toEqual(found);
  });

  it("reports a property whose validators accept a finite set, typed wider", () => {
    const problems = findings(true).filter((one) => one.kind === "problem");
    expect(problems).toEqual([
      {
        kind: "problem",
        at: "status",
        message: '`status` accepts only `"draft"` or `"paid"`, but its type is `string`',
        hint: 'type it `"draft" | "paid"`',
      },
      {
        kind: "problem",
        at: "kind",
        message: '`kind` accepts only `"bug"` or `"task"`, but its type is `string`',
        hint: "type it `(typeof KINDS)[number]`, with `KINDS` declared `as const`",
      },
      {
        kind: "problem",
        at: "color",
        message: "`color` accepts only `Color.Red` or `Color.Blue`, but its type is `string`",
        hint: "type it `Color`",
      },
      {
        kind: "problem",
        at: "priority",
        message: "`priority` accepts only `1`, `2` or `3`, but its type is `number`",
        hint: "type it `1 | 2 | 3`",
      },
      ...ALWAYS,
    ]);
  });

  it("says a list it cannot read is not checked", () => {
    expect(
      findings(true)
        .filter((one) => one.kind === "unknown")
        .map((one) => one.at),
    ).toEqual(["@IsIn(sizes())"]);
  });
});
