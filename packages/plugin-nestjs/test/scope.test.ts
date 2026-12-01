import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { check, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

const RULE = ["nestjs/singleton-becomes-request-scoped"];
const FIX = "keep per-request data in `AsyncLocalStorage` instead of a request-scoped provider";
const CHAIN = "`UsersService` → `TenantContext` → `REQUEST`";

function findings(name: string): Shown[] {
  return shown(check(name, RULE), (file) => readFileSync(file, "utf8"));
}

function problem(at: string, message: string): Shown {
  return { kind: "problem", file: "providers.ts", at, message, hint: FIX };
}

describe("nestjs/singleton-becomes-request-scoped: reported", () => {
  it("reports strategies, scheduled methods, hooks and `Scope.DEFAULT` made request-scoped, with the chain", () => {
    expect(findings("scope-flagged")).toEqual([
      problem(
        "JwtStrategy",
        `\`JwtStrategy\` becomes request-scoped through ${CHAIN}, so Passport cannot register it`,
      ),
      problem(
        "Ticker",
        `\`Ticker\` becomes request-scoped through ${CHAIN}, so \`@Cron\` never runs on it`,
      ),
      problem(
        "HookedExplicit",
        "`HookedExplicit` becomes request-scoped through `ExplicitRequest`, so `onModuleInit` never runs",
      ),
      problem(
        "HookedDurable",
        "`HookedDurable` becomes request-scoped through `Durable` (durable), so `onModuleInit` never runs",
      ),
      problem(
        "HookedToken",
        '`HookedToken` becomes request-scoped through `"TENANT"` → `TenantContext` → `REQUEST`, so `onModuleInit` never runs',
      ),
      problem(
        "HookedFactory",
        '`HookedFactory` becomes request-scoped through `"CONTEXT_FACTORY"`, so `onModuleInit` never runs',
      ),
      problem(
        "Declared",
        `\`Declared\` becomes request-scoped through ${CHAIN}, although it is declared \`Scope.DEFAULT\``,
      ),
      {
        kind: "unknown",
        file: "providers.ts",
        at: '"MAILER_TRANSPORT"',
        message:
          'not checked: whether `Mailer` stays a singleton: no provider of `"MAILER_TRANSPORT"` is in the project',
        hint: 'provide `"MAILER_TRANSPORT"` in the project with `useClass`, `useValue` or `useFactory`',
      },
    ]);
  });
});

describe("nestjs/singleton-becomes-request-scoped: not reported", () => {
  it("accepts transient and static dependencies, and a class request-scoped by its own choice", () => {
    expect(findings("scope-correct")).toEqual([]);
  });
});
