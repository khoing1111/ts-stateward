import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { check, relatedOf, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

const RULE = ["nestjs/stateful-singleton"];
const text = (file: string): string => readFileSync(file, "utf8");
const FIELD =
  "pass the value as a parameter, keep per-request data in `AsyncLocalStorage`, or type the field `Owned<…>` if it is a shared cache";
const MODULE =
  "pass the value as a parameter, keep per-request data in `AsyncLocalStorage`, or type the variable `Owned<…>` if it is a shared cache";

function findings(name: string): Shown[] {
  return shown(check(name, RULE, RULE), text);
}

function problem(at: string, message: string, hint = FIELD): Shown {
  return { kind: "problem", file: "providers.ts", at, message, hint };
}

describe("nestjs/stateful-singleton: reported", () => {
  it("reports fields set, collections changed and module variables written by a singleton's methods", () => {
    expect(findings("state-flagged")).toEqual([
      problem(
        "this.lastUser = user",
        "`run()` of `ReportService`, a singleton that all requests share, sets `this.lastUser`",
      ),
      problem(
        "this.items.push(item)",
        "`add()` of `ReportService`, a singleton that all requests share, changes `this.items` with `push`",
      ),
      problem(
        "this.stats.last = item",
        "`add()` of `ReportService`, a singleton that all requests share, sets `this.stats.last`",
      ),
      problem(
        "this.byId.set(item, this.items.length)",
        "`add()` of `ReportService`, a singleton that all requests share, changes `this.byId` with `set`",
      ),
      problem(
        "this.count++",
        "`add()` of `ReportService`, a singleton that all requests share, sets `this.count`",
      ),
      problem(
        "lastRun = Date.now()",
        "`mark()` of `ReportService`, a singleton that all requests share, sets the module variable `lastRun`",
        MODULE,
      ),
      problem(
        "seen.add(id)",
        "`mark()` of `ReportService`, a singleton that all requests share, changes the module variable `seen` with `add`",
        MODULE,
      ),
      {
        kind: "unknown",
        file: "providers.ts",
        at: '"MAILER_TRANSPORT"',
        message:
          'not checked: whether `TokenUser` is shared by all requests: no provider of `"MAILER_TRANSPORT"` is in the project',
        hint: 'provide `"MAILER_TRANSPORT"` in the project with `useClass`, `useValue` or `useFactory`',
      },
    ]);
  });

  it("lists a field's other writes with its first one", () => {
    const [first] = check("state-flagged", RULE, RULE);
    expect(first === undefined ? [] : relatedOf(first, text)).toEqual([
      {
        file: "providers.ts",
        at: "this.lastUser = user.trim()",
        message: "`rerun()` sets `this.lastUser`",
      },
    ]);
  });

  it("is off unless named as an add-on", () => {
    expect(check("state-flagged", RULE)).toEqual([]);
  });
});

describe("nestjs/stateful-singleton: not reported", () => {
  it("accepts injected dependencies, `Owned` fields, setup hooks, locals, and request-scoped or transient providers", () => {
    expect(findings("state-correct")).toEqual([]);
  });
});

describe("nestjs/stateful-singleton: a lazy initialisation", () => {
  it("names `Owned<…>` first for a value filled once from no parameter, and says a cached promise keeps a rejection", () => {
    const lazy = "type the field `Owned<…>`: a shared cache filled once without request data";
    expect(findings("state-lazy")).toEqual([
      problem(
        'this.client ??= new StorageClient("uploads")',
        "`bucket()` of `StorageService`, a singleton that all requests share, sets `this.client`",
        lazy,
      ),
      problem(
        'this.connecting = connect("https://storage.example")',
        "`connected()` of `StorageService`, a singleton that all requests share, sets `this.connecting`",
        `${lazy}; a rejection stays cached; clear the field when it rejects`,
      ),
      problem(
        "this.byUser ??= new StorageClient(user)",
        "`forUser()` of `StorageService`, a singleton that all requests share, sets `this.byUser`",
      ),
    ]);
  });
});
