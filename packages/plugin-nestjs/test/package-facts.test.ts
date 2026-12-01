import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { check, loadAllRules, parseConfig } from "@stateward/core/internal";
import type { PackageFactsInput } from "@stateward/core";
import { expectMessageStandard } from "@stateward/core/testing";
import { errors } from "@stateward/plugin-errors";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { nestjs } from "../src/index.js";
import { fixture, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

// A filter and a guard from a package, which the pack cannot read: the config's `facts` say what
// the filter catches and whether the guard authenticates.

const RULES = ["nestjs/error-becomes-500", "nestjs/convention/unauthenticated-route"];
const dir = fixture("package-facts");
const lib = path.join(dir, "node_modules", "@acme", "nest-kit");
const text = (file: string): string => readFileSync(file, "utf8");

beforeAll(async () => {
  await loadAllRules([errors()]);
  mkdirSync(lib, { recursive: true });
  writeFileSync(
    path.join(lib, "package.json"),
    '{ "name": "@acme/nest-kit", "version": "1.0.0", "types": "index.d.ts" }\n',
  );
  writeFileSync(
    path.join(lib, "index.d.ts"),
    [
      "export declare class AxiosErrorExceptionFilter {",
      "  catch(error: unknown, host: unknown): void;",
      "}",
      "export declare class JwtGuard {",
      "  canActivate(context: unknown): boolean;",
      "}",
      "export declare class PaymentError extends Error {}",
      "",
    ].join("\n"),
  );
});

afterAll(() => {
  rmSync(path.join(dir, "node_modules"), { recursive: true, force: true });
});

function findings(facts: PackageFactsInput): Shown[] {
  const parsed = parseConfig(
    { preset: "recommended", plugins: [errors(), nestjs()], addons: [RULES[0]], facts },
    dir,
  );
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  const result = check({ config: parsed.value, cwd: dir });
  const ours = result.findings.filter((one) => RULES.includes(one.ruleId));
  expectMessageStandard(ours);
  return shown(ours, text);
}

const FILTER_HINT =
  'state what it catches in the config: `facts: { "@acme/nest-kit": { "@versions": "1.0.0", AxiosErrorExceptionFilter: { catches: ["ErrorClass"] } } }` (`["*"]` when it catches every error)';
const GUARD_HINT =
  'state whether `JwtGuard` authenticates in the config: `facts: { "@acme/nest-kit": { "@versions": "1.0.0", JwtGuard: { authenticates: true } } }` (`false` when it does not)';

describe("facts for a package's NestJS classes", () => {
  it("without them, says what is not checked and names the fact to add", () => {
    const found = findings({});
    expect(found.filter((one) => one.hint === FILTER_HINT).map((one) => one.at)).toEqual([
      "charge",
      "ledger",
    ]);
    // The project states `SessionGuard`, so `JwtGuard` is asked about once, not for each route.
    expect(found.filter((one) => one.hint === GUARD_HINT).map((one) => one.message)).toEqual([
      "not checked: whether `JwtGuard` authenticates: it is declared in `@acme/nest-kit`, and no `facts` line says so",
    ]);
    expect(found).toHaveLength(3);
    // Neither route of `PaymentsController` is reported as unguarded: its guard is not checked.
    expect(found.filter((one) => one.message.includes("has no guard"))).toEqual([]);
  });

  it("reads `catches` for the filter and `authenticates` for the guard", () => {
    const found = findings({
      "@acme/nest-kit": {
        AxiosErrorExceptionFilter: { catches: ["PaymentError"] },
        JwtGuard: { authenticates: true },
      },
    });
    // The filter catches the package's `PaymentError`; the project's `LedgerError` gets through.
    expect(found.map((one) => [one.kind, one.at, one.message])).toEqual([
      [
        "problem",
        "ledger",
        "`LedgerError`, thrown in `ledger()`, reaches `GET /payments/ledger` with no HTTP status, so NestJS answers 500 Internal Server Error",
      ],
    ]);
  });

  it('reads `["*"]` as catching every error, and a full class id as written', () => {
    expect(
      findings({
        "@acme/nest-kit": {
          AxiosErrorExceptionFilter: { catches: ["*"] },
          JwtGuard: { authenticates: true },
        },
      }),
    ).toEqual([]);
    const byId = findings({
      "@acme/nest-kit": {
        AxiosErrorExceptionFilter: { catches: ["package:@acme/nest-kit#PaymentError"] },
        JwtGuard: { authenticates: true },
      },
    });
    expect(byId.map((one) => one.at)).toEqual(["ledger"]);
  });

  it("takes `authenticates: false` as a guard that does not authenticate", () => {
    const found = findings({
      "@acme/nest-kit": {
        AxiosErrorExceptionFilter: { catches: ["*"] },
        JwtGuard: { authenticates: false },
      },
    });
    // The guard is stated not to authenticate, so the routes it guards are not covered.
    expect(found.map((one) => [one.message, one.hint])).toEqual([
      [
        "`GET /payments/charge` has no guard stated as authenticating and is not marked public",
        "add `@UseGuards(SessionGuard)`",
      ],
      [
        "`GET /payments/ledger` has no guard stated as authenticating and is not marked public",
        "add `@UseGuards(SessionGuard)`",
      ],
    ]);
  });
});

describe("facts for a package's NestJS classes, stated for some versions", () => {
  it("applies them to a project that runs a version in their range", () => {
    const facts = {
      "@acme/nest-kit": {
        "@versions": "^1.0.0",
        AxiosErrorExceptionFilter: { catches: ["*"] },
        JwtGuard: { authenticates: true },
      },
    };
    expect(findings(facts)).toEqual([]);
  });

  it("does not apply them to another version: not checked, with the reason and what to change", () => {
    const found = findings({
      "@acme/nest-kit": {
        "@versions": "^2.0.0",
        AxiosErrorExceptionFilter: { catches: ["*"] },
        JwtGuard: { authenticates: true },
      },
    });
    expect(
      found
        .filter((one) => one.message.includes("authenticates"))
        .map((one) => [one.message, one.hint]),
    ).toEqual([
      [
        "not checked: whether `JwtGuard` authenticates: the facts stated for `@acme/nest-kit` are for `^2.0.0`; the project has `1.0.0`",
        'check the facts for `@acme/nest-kit` against the version the project runs, then add that version to their `"@versions"`',
      ],
      [
        'not checked: `"@acme/nest-kit": { JwtGuard: { authenticates: true } }` in `facts` does not load: the facts stated for `@acme/nest-kit` are for `^2.0.0`; the project has `1.0.0`',
        'check the facts for `@acme/nest-kit` against the version the project runs, then add that version to their `"@versions"`',
      ],
    ]);
    // The filter's `catches` line is left out too: the routes it would cover are not checked.
    expect(
      found.filter((one) => one.message.includes("answers 500")).map((one) => one.message),
    ).toEqual([
      "not checked: whether `GET /payments/charge` answers 500: the facts stated for `@acme/nest-kit` are for `^2.0.0`; the project has `1.0.0`",
      "not checked: whether `GET /payments/ledger` answers 500: the facts stated for `@acme/nest-kit` are for `^2.0.0`; the project has `1.0.0`",
    ]);
  });
});

describe("facts for a package's NestJS classes: the config", () => {
  it("rejects an unknown key and a wrong type", () => {
    const parsed = parseConfig(
      {
        plugins: [nestjs()],
        facts: {
          "@acme/nest-kit": {
            AxiosErrorExceptionFilter: { catches: "AxiosError", catch: ["AxiosError"] },
            JwtGuard: { authenticates: "yes" },
            OtherFilter: { catches: ["*", "AxiosError"] },
          },
        },
      },
      dir,
      "stateward.config.mjs",
      () => undefined,
      (name, entry) => (name === "@acme/nest-kit" && entry === "JwtGuard" ? 7 : undefined),
    );
    expect(parsed.ok ? [] : parsed.errors).toEqual([
      'facts["@acme/nest-kit"]["AxiosErrorExceptionFilter"].catches must be a non-empty array of error classes, like ["package:axios#AxiosError"], or ["*"] for every error',
      'facts["@acme/nest-kit"]["AxiosErrorExceptionFilter"]: unknown fact "catch"; facts are "throws", "rejects", "returns", "neverRejects", "cleanup", "catches", "authenticates", "external", "extends" or "inheritedFacts"',
      'facts["@acme/nest-kit"]["JwtGuard"] (line 7).authenticates must be true or false',
      'facts["@acme/nest-kit"]["OtherFilter"].catches must be a non-empty array of error classes, like ["package:axios#AxiosError"], or ["*"] for every error',
    ]);
  });
});
