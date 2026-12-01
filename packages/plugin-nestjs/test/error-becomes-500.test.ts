import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadAllRules } from "@stateward/core/internal";
import { checkFixture, expectMessageStandard } from "@stateward/core/testing";
import type { Finding } from "@stateward/core";
import { errors } from "@stateward/plugin-errors";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { nestjs } from "../src/index.js";
import { openHint } from "../src/errors-500.js";
import { fixture, relatedOf, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

// What NestJS 12.5.1 answers for each case of these fixtures is probed in
// nest-probe/src/nest4-errors.ts: a plain error from a service gives 500, a filter maps the class
// its `@Catch` names and its subclasses, `@Catch()` catches every error, and a subclass of
// `HttpException` keeps its status.

const RULE = "nestjs/error-becomes-500";
const text = (file: string): string => readFileSync(file, "utf8");

// The errors pack is imported as built (a package of its own): its rules load here, as the setup
// file loads those of the source packs.
beforeAll(async () => {
  await loadAllRules([errors()]);
});

function findingsOf(name: string): readonly Finding[] {
  const { findings } = checkFixture(fixture(name), [errors(), nestjs()], {}, [RULE]);
  expectMessageStandard(findings);
  return findings.filter((one) => one.ruleId === RULE);
}

function fix(name: string, instead = "throw an `HttpException` subclass instead"): string {
  return `${instead} (for example \`UnprocessableEntityException\`), or add an exception filter with \`@Catch(${name})\` that maps it to a status`;
}

function problem(file: string, at: string, message: string, hint: string): Shown {
  return { kind: "problem", file, at, message, hint };
}

function unknown(file: string, at: string, message: string, hint: string): Shown {
  return { kind: "unknown", file, at, message, hint };
}

const ERROR_FIX =
  "throw an `HttpException` subclass instead (for example `UnprocessableEntityException`)";

function related(file: string, at: string, message: string) {
  return { file, at, message };
}

describe("nestjs/error-becomes-500: reported", () => {
  it("reads a `@Catch` of a platform class that is not an error as catching none of the route's errors", () => {
    expect(shown(findingsOf("error500-platform-class"), text)).toEqual([
      problem(
        "reports.ts",
        "list",
        "`TypeError`, thrown in `list()`, reaches `GET /reports` with no HTTP status, so NestJS answers 500 Internal Server Error",
        fix("TypeError"),
      ),
    ]);
  });

  it("reports an error with no status from a direct throw, a service, a rejection and a package", () => {
    // `limits.ts` has a filter on another controller and one registered nowhere: neither catches
    // the `QuotaError` of `PaymentsController`.
    const found = findingsOf("error500-reported");
    expect(shown(found, text)).toEqual([
      problem(
        "limits.ts",
        "check",
        "`TypeError`, thrown in `check()`, reaches `GET /limits/:amount` with no HTTP status, so NestJS answers 500 Internal Server Error",
        fix("TypeError"),
      ),
      problem(
        "payments.ts",
        "pay",
        "`CardDeclinedError`, thrown by `paymentsService.charge()`, reaches `POST /payments` with no HTTP status, so NestJS answers 500 Internal Server Error",
        fix("CardDeclinedError"),
      ),
      problem(
        "payments.ts",
        "refund",
        "`RefundFailedError`, thrown by `paymentsService.refund()`, reaches `POST /payments/:id/refund` with no HTTP status, so NestJS answers 500 Internal Server Error",
        fix("RefundFailedError"),
      ),
      problem(
        "payments.ts",
        "capture",
        "`GatewayError`, thrown by `paymentsService.capture()`, reaches `POST /payments/:id/capture` with no HTTP status, so NestJS answers 500 Internal Server Error",
        fix("GatewayError", "catch it and throw an `HttpException` subclass"),
      ),
      problem(
        "payments.ts",
        "quota",
        "`QuotaError`, thrown in `quota()`, reaches `GET /payments/quota` with no HTTP status, so NestJS answers 500 Internal Server Error",
        fix("QuotaError"),
      ),
    ]);
    expect(found.map((one) => relatedOf(one, text))).toEqual([
      [
        related(
          "limits.ts",
          'throw new TypeError("amount is not a number");',
          "`TypeError` is thrown here",
        ),
      ],
      [
        related(
          "payments.ts",
          "this.paymentsService.charge(amount)",
          "`paymentsService.charge()` can throw `CardDeclinedError`",
        ),
        related(
          "payments.ts",
          'new CardDeclinedError("card declined")',
          "`CardDeclinedError` is thrown here",
        ),
      ],
      [
        related(
          "payments.ts",
          "this.paymentsService.refund(id)",
          "`paymentsService.refund()` can throw `RefundFailedError`",
        ),
        related(
          "payments.ts",
          'new RefundFailedError("refund failed")',
          "`RefundFailedError` is thrown here",
        ),
      ],
      [
        related(
          "payments.ts",
          "this.paymentsService.capture(id)",
          "`paymentsService.capture()` can throw `GatewayError`",
        ),
        related("payments.ts", "capture", "`capture()` throws `GatewayError`"),
      ],
      [
        related(
          "payments.ts",
          'throw new QuotaError("over quota");',
          "`QuotaError` is thrown here",
        ),
      ],
    ]);
  });
});

describe("nestjs/error-becomes-500: not reported", () => {
  it("passes HttpException subclasses, rethrown and mapped errors, unreachable throws, and errors a filter of the route catches", () => {
    // Only the control route, whose plain `Error` no filter catches, is reported: `@Catch(Error)`
    // would also catch every `HttpException`, so its fix is the first half only.
    expect(shown(findingsOf("error500-handled"), text)).toEqual([
      problem(
        "app.ts",
        "plain",
        "`Error`, thrown in `plain()`, reaches `GET /orders/plain` with no HTTP status, so NestJS answers 500 Internal Server Error",
        ERROR_FIX,
      ),
    ]);
  });

  it("passes every route when a filter with `@Catch()` catches every error", () => {
    expect(findingsOf("error500-catch-all")).toEqual([]);
  });
});

describe("nestjs/error-becomes-500: not checked", () => {
  it("says which part of a route it cannot follow: a possible error, an unread filter or interceptor, a route it does not read (changed by R132: a package call no line states is counted apart)", () => {
    expect(shown(findingsOf("error500-unknown"), text)).toEqual([
      unknown(
        "app.ts",
        "find",
        "not checked: whether `GET /ledger/find` answers 500: `MissingError` may already be caught",
        "catch the error with an `instanceof` test, so stateward can tell whether it is handled",
      ),
      unknown(
        "app.ts",
        "sync",
        "not checked: whether `GET /ledger/sync` answers 500: `...SYNC_ERRORS` in its `@Catch` is not a class stateward can name",
        "pass error classes to the filter's `@Catch(…)` and register the filter by its class",
      ),
      unknown(
        "more.ts",
        "find",
        "not checked: whether the route `find()` of `ArchiveController` answers 500: it is declared in the base class `ReadController`",
        "declare the route in `ArchiveController`, calling the base class's method",
      ),
      unknown(
        "more.ts",
        "list",
        "not checked: whether `GET /archive` answers 500: the interceptor `MapErrorsInterceptor` calls `catchError`, which may map the error",
        "check that the interceptor maps each error to an `HttpException` or rethrows it",
      ),
      unknown(
        "more.ts",
        "events",
        "not checked: whether the `@Sse` route `events()` of `ArchiveController` answers 500: errors of an event stream are not read",
        "handle the stream's errors in the observable, for example with `catchError`",
      ),
    ]);
  });

  it("judges a route on what is known: a package call no `facts` line states is one of the run's unstated places, with the line it needs (R132)", () => {
    const result = checkFixture(fixture("error500-unknown"), [errors(), nestjs()], {}, [RULE]);
    expect(
      (result.unstated ?? []).map((one) => ({
        ruleId: one.ruleId,
        at: text(one.location.file).slice(one.location.start, one.location.end),
        needs: one.needs,
      })),
    ).toEqual([
      {
        ruleId: RULE,
        at: "record",
        needs: [{ module: "ledger-client", name: "post", states: ["rejects"] }],
      },
    ]);
  });

  it('with `unstatedCalls: "not-checked"`, makes such a route "not checked", with the line it needs (R132)', () => {
    const { findings } = checkFixture(
      fixture("error500-unknown"),
      [errors(), nestjs()],
      { [RULE]: ["error", { unstatedCalls: "not-checked" }] },
      [RULE],
    );
    expectMessageStandard(findings);
    expect(
      shown(
        findings.filter((one) => one.ruleId === RULE && one.message.includes("/ledger/record")),
        text,
      ),
    ).toEqual([
      unknown(
        "app.ts",
        "record",
        "not checked: whether `GET /ledger/record` answers 500: `post` (ledger-client: its errors are not stated)",
        'state what it rejects with in the config: `facts: { "ledger-client": { post: { rejects: ["ErrorClass"] } } }`',
      ),
    ]);
  });

  it("reports once that it needs the errors pack when the errors pack is not in plugins", () => {
    const { findings } = checkFixture(fixture("error500-reported"), [nestjs()], {}, [RULE]);
    expectMessageStandard(findings);
    const found = findings.filter((one) => one.ruleId === RULE);
    expect(found.map((one) => ({ kind: one.kind, message: one.message, hint: one.hint }))).toEqual([
      {
        kind: "unknown",
        message:
          "not checked: `nestjs/error-becomes-500` reads `errors/throws`, and the `errors` pack is not in `plugins`",
        hint: "add `errors()` to `plugins`",
      },
    ]);
  });
});

describe("nestjs/error-becomes-500: an error with a `statusCode`, by the NestJS version", () => {
  const PLAIN = problem(
    "payments.ts",
    "pay",
    "`Error`, thrown by `payments.charge()`, reaches `GET /payments` with no HTTP status, so NestJS answers 500 Internal Server Error",
    "throw an `HttpException` subclass instead (for example `UnprocessableEntityException`)",
  );

  it("is answered with its status on NestJS 11", () => {
    expect(shown(findingsOf("error500-status-11"), text)).toEqual([PLAIN]);
  });

  // The NestJS 12 docs state the status only for an error in the shape `http-errors` produces.
  it("is not checked on NestJS 12", () => {
    expect(shown(findingsOf("error500-status-12"), text)).toEqual([
      PLAIN,
      unknown(
        "payments.ts",
        "pay",
        "not checked: whether `GET /payments` answers 500: on NestJS 12, the docs do not say whether `DeclinedError`'s `statusCode` is its status",
        "extend `HttpException`, or throw an error of `http-errors`",
      ),
    ]);
  });

  it("is not checked when the version is not known", () => {
    expect(shown(findingsOf("error500-status-unknown"), text)).toEqual([
      PLAIN,
      unknown(
        "payments.ts",
        "pay",
        "not checked: whether `GET /payments` answers 500: `DeclinedError`'s `statusCode` is its status on NestJS 8 to 11; the version is not known",
        "install `@nestjs/core` for this project, so its copy matches package.json",
      ),
    ]);
  });
});

describe("nestjs/error-becomes-500: an error of `http-errors`, by the NestJS version", () => {
  const dir = fixture("error500-http-errors-unknown");
  const modules = path.join(dir, "node_modules");

  beforeAll(() => {
    const pkg = path.join(modules, "http-errors");
    mkdirSync(pkg, { recursive: true });
    writeFileSync(
      path.join(pkg, "package.json"),
      '{ "name": "http-errors", "version": "2.0.0", "types": "index.d.ts" }\n',
    );
    writeFileSync(
      path.join(pkg, "index.d.ts"),
      "export declare class HttpError extends Error {\n  status: number;\n  statusCode: number;\n}\nexport declare class NotFound extends HttpError {}\n",
    );
  });

  afterAll(() => {
    rmSync(modules, { recursive: true, force: true });
  });

  it("is not checked when the version is not known", () => {
    expect(shown(findingsOf("error500-http-errors-unknown"), text)).toEqual([
      unknown(
        "refunds.ts",
        "find",
        "not checked: whether `GET /refunds` answers 500: `NotFound` of `http-errors` has its status on NestJS 8 to 12; the version is not known",
        "install `@nestjs/core` for this project, so its copy matches package.json",
      ),
    ]);
  });
});

describe("nestjs/error-becomes-500: the hint for a package's class whose parent is not known", () => {
  const info = { name: "QueryFailedError", parent: null, open: true, fields: [] };

  const key = {
    kind: "named" as const,
    module: "typeorm",
    name: "QueryFailedError",
    version: "0.3.17",
  };

  it("names the parent its declaration writes, under the key of its declaration, for the version that runs", () => {
    expect(
      openHint("package:typeorm#QueryFailedError", "QueryFailedError", {
        ...info,
        declared: "TypeORMError",
        key,
      }),
    ).toBe(
      'state what `QueryFailedError` extends in the config: `facts: { "typeorm": { "@versions": "0.3.17", QueryFailedError: { extends: "TypeORMError" } } }`',
    );
  });

  it("asks for the parent when no declaration names it", () => {
    expect(
      openHint("package:typeorm#QueryFailedError", "QueryFailedError", {
        ...info,
        key: { kind: "named", module: "typeorm", name: "QueryFailedError" },
      }),
    ).toBe(
      'state what `QueryFailedError` extends in the config: `facts: { "typeorm": { QueryFailedError: { extends: "Error" } } }`, with its parent class in place of `Error`',
    );
  });

  it("gives no line, and says why, without a declaration or a key that names it (R132)", () => {
    expect(openHint("package:typeorm#QueryFailedError", "QueryFailedError", info)).toBe(
      "`QueryFailedError` has no declaration in its package's types, so no `facts` line can name it: catch it and throw a class stateward follows",
    );
    expect(
      openHint("package:typeorm#QueryFailedError", "QueryFailedError", {
        ...info,
        key: {
          kind: "unnamed",
          name: "QueryFailedError",
          reason: "no name from `typeorm`, as the project imports it, reaches its declaration",
        },
      }),
    ).toBe(
      "`QueryFailedError` cannot be named in `facts` (no name from `typeorm`, as the project imports it, reaches its declaration): catch it and throw a class stateward follows",
    );
  });
});
