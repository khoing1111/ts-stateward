import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { check } from "./helpers.js";

const RULE = ["nestjs/validator-type-mismatch"];

function findings(name: string): Record<string, string>[] {
  return check(name, RULE).map((finding) => ({
    kind: finding.kind === "problem" ? finding.severity : finding.kind,
    at: readFileSync(finding.location.file, "utf8").slice(
      finding.location.start,
      finding.location.end,
    ),
    message: finding.message,
    hint: finding.hint,
  }));
}

const UNION_FIX =
  'validate it with a discriminator: `@Type(() => Base, { discriminator: { property: "kind", subTypes: [...] } })`, or a schema';
const RECORD_FIX =
  "validate it with a schema such as `z.record(z.string(), ActionSchema)`, or a custom validator";

describe("nestjs/validator-type-mismatch: unions of shapes and records", () => {
  it("reports a union whose validators accept a value outside every member, and a validated record", () => {
    expect(findings("shapes-flagged")).toEqual([
      {
        kind: "error",
        at: "payment",
        message: "`payment` accepts values that match neither `CardPayment` nor `BankPayment`",
        hint: UNION_FIX,
      },
      {
        kind: "error",
        at: "refund",
        message: "`refund` accepts values that match neither `CardPayment` nor `Wallet`",
        hint: UNION_FIX,
      },
      {
        kind: "error",
        at: "actions",
        message:
          "`actions` is a `Record<string, Action>`, which class-validator does not validate per value",
        hint: RECORD_FIX,
      },
      {
        kind: "error",
        at: "byId",
        message:
          "`byId` is a `{ [id: string]: Action }`, which class-validator does not validate per value",
        hint: RECORD_FIX,
      },
    ]);
  });

  it("accepts a discriminated union and an array of actions", () => {
    expect(findings("shapes-correct")).toEqual([]);
  });
});
