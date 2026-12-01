import { describe, expect, it } from "vitest";
import { check, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

function findings(name: string): Shown[] {
  return shown(check(name, "synchronize-enabled"));
}

function problem(file: string, at = "synchronize: true"): Shown {
  return {
    kind: "problem",
    file,
    at,
    message:
      "`synchronize: true` changes the schema on every start, which can drop columns and their data",
    hint: "set `synchronize: false` and use migrations",
  };
}

function unknown(at: string, message: string, hint: string): Shown {
  return { kind: "unknown", file: "data-source.ts", at, message: `not checked: ${message}`, hint };
}

describe("typeorm/synchronize-enabled: reported", () => {
  it("reports `synchronize: true` in data sources and TypeOrmModule options, outside test files, written or held in a `const`", () => {
    expect(findings("sync-flagged")).toEqual([
      problem("app.module.ts"),
      problem("app.module.ts"),
      problem("app.module.ts"),
      problem("data-source.ts"),
      problem("data-source.ts", "synchronize"),
    ]);
  });
});

describe("typeorm/synchronize-enabled: not reported", () => {
  it("accepts `synchronize: false`, a `const` holding `false`, and options without it", () => {
    expect(findings("sync-correct")).toEqual([]);
  });
});

describe("typeorm/synchronize-enabled: not checked", () => {
  it("says how to make a value, options and a factory that are not read checkable", () => {
    expect(findings("sync-unread")).toEqual([
      unknown(
        "sync",
        "whether the data source sets `synchronize: true`: its value is not a literal",
        "write `synchronize: false`, and keep a test database's setting in its test files",
      ),
      unknown(
        "loadOptions()",
        "whether the data source sets `synchronize: true`: its options are not an object literal",
        "write the options as an object literal, or a `const` holding one",
      ),
      unknown(
        "...base",
        "whether the data source sets `synchronize: true`: its options are spread",
        "write `synchronize: false` in the options",
      ),
      unknown(
        "{ useClass: TypeOrmConfig }",
        "whether `TypeOrmModule.forRootAsync(…)` sets `synchronize: true`: it has no `useFactory` written in the call",
        "return the options from a `useFactory` written in the call",
      ),
      unknown(
        "synchronize",
        "whether the data source sets `synchronize: true`: `synchronize` is a variable",
        "write `synchronize: false`, and keep a test database's setting in its test files",
      ),
    ]);
  });
});
