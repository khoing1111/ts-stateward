import { describe, expect, it } from "vitest";
import { check, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

function findings(name: string): Shown[] {
  return shown(check(name, "timestamp-without-time-zone"));
}

function problem(at: string, property: string): Shown {
  return {
    kind: "problem",
    file: "event.ts",
    at,
    message: `\`${property}\` is \`timestamp\`, so its value shifts with the time zone of the process that reads it`,
    hint: `use \`type: "timestamptz"\`; if local time is meant, declare it: \`implements LocalTimestamp<"${property}">\`, or write \`"timestamp without time zone"\``,
  };
}

describe("typeorm/timestamp-without-time-zone: reported", () => {
  it("reports `timestamp` columns and date columns without a type, as warnings", () => {
    expect(findings("timestamp-flagged")).toEqual([
      problem("Date", "archivedAt"),
      problem("Column", "placedAt"),
      problem('"timestamp"', "startsAt"),
      problem('"timestamp"', "endsAt"),
      problem("CreateDateColumn", "createdAt"),
      problem("UpdateDateColumn", "updatedAt"),
      problem('"timestamp"', "deletedAt"),
    ]);
    expect(
      check("timestamp-flagged", "timestamp-without-time-zone").map((one) =>
        one.kind === "problem" ? one.severity : one.kind,
      ),
    ).toEqual(["warning", "warning", "warning", "warning", "warning", "warning", "warning"]);
  });
});

describe("typeorm/timestamp-without-time-zone: not reported", () => {
  it("accepts `timestamptz`, local time written in full or declared with the marker", () => {
    expect(findings("timestamp-correct")).toEqual([]);
  });
});

describe("typeorm/timestamp-without-time-zone: not checked", () => {
  it("says what to write for unread options, an unread type and an unread data source", () => {
    expect(findings("timestamp-unread")).toEqual([
      {
        kind: "unknown",
        file: "data-source.ts",
        at: "new DataSource({ ...options, entities: [Event] })",
        message:
          "not checked: whether 1 `timestamp` column keeps its time zone: the options of the data source are spread",
        hint: "write `type` as a literal in the data source options",
      },
      {
        kind: "unknown",
        file: "event.ts",
        at: "timeOptions()",
        message:
          "not checked: whether `startsAt` is `timestamp`: the options of `@Column` are not an object literal",
        hint: "write the options as an object literal in the decorator, or a `const` holding one",
      },
      {
        kind: "unknown",
        file: "event.ts",
        at: "kind",
        message: "not checked: whether `endsAt` is `timestamp`: its type is not a string literal",
        hint: 'write the type as a string literal: `type: "timestamptz"`',
      },
    ]);
  });

  it("does not judge another database", () => {
    expect(findings("timestamp-mysql")).toEqual([
      {
        kind: "unknown",
        file: "event.ts",
        at: 'new DataSource({ type: "mysql", entities: [Event] })',
        message:
          "not checked: whether 1 `timestamp` column keeps its time zone: the data source is `mysql`, not PostgreSQL",
        hint: 'turn the rule off for this project: `"typeorm/timestamp-without-time-zone": "off"`',
      },
    ]);
  });
});
