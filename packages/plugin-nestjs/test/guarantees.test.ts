import path from "node:path";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createChecker, parseConfig } from "@stateward/core";
import { describeStatus, proveGuarantees } from "@stateward/core/internal";
import { nestjs } from "../src/index.js";
import { messageProblems } from "@stateward/core/testing";
import { check, fixture, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

/**
 * Each guarantee the pack lists for a fixture, as `stateward guarantees` proves it:
 * `<file> <guarantee> <name> (<marker>): <status>`, then each error or place not checked.
 */
function listed(name: string): string[] {
  const dir = fixture(name);
  const parsed = parseConfig({ plugins: [nestjs()], preset: "recommended" }, dir);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  const checker = createChecker({ config: parsed.value, cwd: dir });
  const result = checker.check();
  const active = new Set(result.findings.map((one) => one.ruleId));
  for (const id of Object.keys(nestjs().rules)) active.add(`nestjs/${id}`);
  const at = (location: { file: string; start: number; end: number }): string =>
    readFileSync(location.file, "utf8").slice(location.start, location.end);
  return proveGuarantees(checker.guarantees(), result.findings, active).flatMap((proof) => {
    const { stated, status } = proof;
    const head = `${path.relative(dir, stated.location.file)} ${stated.guarantee} ${stated.name} (${stated.marker}): ${describeStatus(proof)}`;
    const details =
      status.kind === "unproven"
        ? status.errors.map((error) => `  ${at(error.location)}: ${error.message}`)
        : status.kind === "unchecked"
          ? status.places.map((place) => `  ${at(place.location)}: not checked: ${place.reason}`)
          : [];
    return [head, ...details];
  });
}

describe("nestjs: the guarantees it proves", { timeout: 60_000 }, () => {
  it("lists every guarantee with what holds, what breaks it, and what it cannot prove", () => {
    expect(listed("guarantees")).toEqual([
      "auth.ts singleton JwtStrategy (PassportStrategy): proven for 1 provider",
      "auth.ts current-user-type JwtStrategy.validate() (JwtPayload): not proven: 3 errors",
      "  user: `user: User` on `GET /users/profile` is not what its guard sets: `JwtStrategy.validate()` returns `JwtPayload`",
      "  user: `user: JwtPayload` on `GET /users/reader` is not what its guard sets: `ReaderGuard.handleRequest()` returns `Reader`",
      "  user: `user: JwtPayload` on `GET /users/feed` is not what its guard sets: the route is marked public, so `user` can be `undefined`",
      "auth.ts singleton ApiKeyStrategy (PassportStrategy): proven for 1 provider",
      "auth.ts current-user-type ApiKeyStrategy.validate() (no declared type): not checked: whether `user: { key: string }` on `GET /users/key` is what its guard sets: `ApiKeyStrategy.validate()` has no declared return type: declare what `ApiKeyStrategy.validate` returns, for example `(…): Promise<User>`",
      "  validate: not checked: whether `user: { key: string }` on `GET /users/key` is what its guard sets: `ApiKeyStrategy.validate()` has no declared return type: declare what `ApiKeyStrategy.validate` returns, for example `(…): Promise<User>`",
      "auth.ts guard-sets-user JwtAuthGuard (AuthenticationGuard): proven for 1 route",
      "auth.ts guard-sets-user SessionGuard (AuthenticationGuard): proven for 1 route",
      "auth.ts guard-sets-user HeaderGuard (AuthenticationGuard): not proven: 1 error",
      "  return true;: `HeaderGuard` lets a request through without setting `request.user`: `return true;`",
      "auth.ts guard-sets-user DelegatingGuard (AuthenticationGuard): not checked: whether `DelegatingGuard` sets `request.user` first: `DelegatingGuard.canActivate` returns `check(context)`: return `true` or `false` in `canActivate`, after setting `request.user`",
      "  check(context): not checked: whether `DelegatingGuard` sets `request.user` first: `DelegatingGuard.canActivate` returns `check(context)`: return `true` or `false` in `canActivate`, after setting `request.user`",
      "main.ts handler-input handler parameters get their declared types (pack invariant): not proven: 3 errors",
      "  user: `user: User` on `GET /users/profile` is not what its guard sets: `JwtStrategy.validate()` returns `JwtPayload`",
      "  user: `user: JwtPayload` on `GET /users/reader` is not what its guard sets: `ReaderGuard.handleRequest()` returns `Reader`",
      "  user: `user: JwtPayload` on `GET /users/feed` is not what its guard sets: the route is marked public, so `user` can be `undefined`",
      "main.ts route-authenticated every route is authenticated or public (pack invariant): not proven: 1 error",
      "  reader: `GET /users/reader` has no guard stated as authenticating and is not marked public",
      "providers.ts singleton Clock (Scope.DEFAULT): proven for 1 provider",
      "providers.ts singleton Warmer (onModuleInit()): not proven: 1 error",
      "  Warmer: `Warmer` becomes request-scoped through `TenantContext` → `REQUEST`, so `onModuleInit` never runs",
      "providers.ts singleton Events (Scope.DEFAULT): not checked: whether `Events` stays a singleton: the scope of `Subject` from `rxjs` is not readable: provide `Subject` in the project with `useFactory` or `useValue`, so its scope is read there",
      "  Subject<string>: not checked: whether `Events` stays a singleton: the scope of `Subject` from `rxjs` is not readable: provide `Subject` in the project with `useFactory` or `useValue`, so its scope is read there",
    ]);
  });

  // The docs name `property` but do not say what it does: where the user is, is not known.
  it("does not check the request user where `PassportModule.register({ property })` names it", () => {
    expect(listed("guarantees-property")).toEqual([
      "app.ts singleton HeaderStrategy (PassportStrategy): proven for 1 provider",
      "app.ts current-user-type HeaderStrategy.validate() (Payload): proven for 2 routes",
      "app.ts handler-input handler parameters get their declared types (pack invariant): not checked: whether `user: Payload` on `GET /q/user` is what its guard sets: the NestJS docs do not describe the `property` of `PassportModule.register`: check by hand which request property holds the user (and 1 more)",
      "  user: not checked: whether `user: Payload` on `GET /q/user` is what its guard sets: the NestJS docs do not describe the `property` of `PassportModule.register`: check by hand which request property holds the user",
      "  principal: not checked: whether `principal: Payload` on `GET /q/principal` is what its guard sets: the NestJS docs do not describe the `property` of `PassportModule.register`: check by hand which request property holds the user",
    ]);
  });

  const CONFIGS: Record<string, string[]> = {
    "guarantees-config": [
      'app.ts typed-config ConfigModule.forRoot({ validate }) (Env): not checked: whether `plain.get("PORT")` matches the config type: `ConfigService` has no type (and 1 more)',
      '  this.plain.get("PORT"): not checked: whether `plain.get("PORT")` matches the config type: `ConfigService` has no type',
      "  process.env.PORT: not checked: whether `process.env.PORT` matches the config type: it is read outside the config",
    ],
    "config-flagged": [
      "app.ts typed-config ConfigModule.forRoot({ validate }) (Env): not proven: 2 errors",
      '  this.config.get<number>("TTL"): `get<number>("TTL")` reads `TTL`, which `Env` types as `string`',
      '  this.typed.get<number>("TTL"): `get<number>("TTL")` reads `TTL`, which `Env` types as `string`',
    ],
    "config-joi": [
      "app.ts typed-config ConfigModule.forRoot({ validationSchema }) (validationSchema): not checked: whether `ConfigService` reads match the config type: a Joi `validationSchema` has no TypeScript type: replace `validationSchema` with `validate: (raw) => schema.parse(raw)` declared to return the config's type",
      "  validationSchema: Joi.object({ TTL: Joi.number().default(60) }): not checked: whether `ConfigService` reads match the config type: a Joi `validationSchema` has no TypeScript type: replace `validationSchema` with `validate: (raw) => schema.parse(raw)` declared to return the config's type",
    ],
    "config-correct": [
      "app.ts typed-config ConfigModule.forRoot({ validate }) (Env): proven for 2 reads",
    ],
  };

  it.each(Object.keys(CONFIGS))("lists the config's type with its reads (%s)", (name) => {
    expect(listed(name)).toEqual(CONFIGS[name]);
  });
});

describe("nestjs: findings against a guarantee", { timeout: 60_000 }, () => {
  it("links each finding of the guarantee fixtures to the guarantees it breaks", () => {
    for (const name of ["guarantees", "guarantees-property", "guarantees-config"]) {
      const found = check(name);
      // Each finding of the guarantee fixtures stands against a guarantee, as `check` links it;
      // an untyped config read is an info, listed as a place not checked instead.
      const unlinked = found.filter(
        (one) =>
          one.kind !== "failure" &&
          one.guarantees === undefined &&
          !(one.kind === "problem" && one.severity === "info"),
      );
      expect(unlinked).toEqual([]);
    }
  });

  it("holds each place a guarantee lists as not checked to the headline standard", () => {
    const names = [
      "guarantees",
      "guarantees-property",
      "guarantees-config",
      "review-user",
      "review-guard",
      "review-scope",
      "review-config",
      "review-input",
      "review-guard2",
      "review-user2",
    ];
    const problems = names.flatMap((name) => {
      const dir = fixture(name);
      const parsed = parseConfig({ plugins: [nestjs()], preset: "recommended" }, dir);
      if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
      const checker = createChecker({ config: parsed.value, cwd: dir });
      checker.check();
      return checker.guarantees().flatMap((stated) =>
        (stated.unchecked ?? []).flatMap((place) =>
          messageProblems({
            kind: "unknown",
            ruleId: stated.ruleId,
            message: `not checked: ${place.reason}`,
            hint: "add the type",
            location: place.location,
          }).map((problem) => `${name}: ${place.reason}: ${problem}`),
        ),
      );
    });
    expect(problems).toEqual([]);
  });

  it("makes a finding against a stated guarantee an error", () => {
    const broken = check("guarantees").filter(
      (one) => one.kind === "problem" && one.message.includes("is not what its guard sets"),
    );
    expect(broken.map((one) => (one.kind === "problem" ? one.severity : one.kind))).toEqual([
      "error",
      "error",
      "error",
    ]);
  });
});

/** The review's cases (2026-11-20): each reads "not proven" or "not checked", or is an error. */
const REVIEW_LISTS: Record<string, string[]> = {
  "review-user": [
    "auth.ts singleton JwtStrategy (PassportStrategy): proven for 1 provider",
    "auth.ts current-user-type JwtStrategy.validate() (User): not proven: 2 errors",
    "  user: `user: User` on `GET /u/samename` is not what its guard sets: `JwtStrategy.validate()` returns `User` from `payload.ts`",
    "  user: `user: Payload` on `GET /u/optional` is not what its guard sets: `OptionalGuard.handleRequest()` can return `null`",
    "auth.ts singleton LooseStrategy (PassportStrategy): proven for 1 provider",
    "auth.ts current-user-type LooseStrategy.validate() (Loose): not proven: 1 error",
    "  user: `user: { sub: string; email: string }` on `GET /u/loose` is not what its guard sets: `LooseStrategy.validate()` returns `Loose`",
    "auth.ts singleton MixedStrategy (PassportStrategy): proven for 1 provider",
    "auth.ts current-user-type MixedStrategy.validate() (User): proven for 1 route",
    "auth.ts singleton DynStrategy (PassportStrategy): proven for 1 provider",
    "auth.ts current-user-type DynStrategy.validate() (User): not checked: which routes `DynStrategy` authenticates: its name is not a string literal",
    "  validate: not checked: which routes `DynStrategy` authenticates: its name is not a string literal",
    "main.ts handler-input handler parameters get their declared types (pack invariant): not proven: 3 errors",
    "  user: `user: User` on `GET /u/samename` is not what its guard sets: `JwtStrategy.validate()` returns `User` from `payload.ts`",
    "  user: `user: { sub: string; email: string }` on `GET /u/loose` is not what its guard sets: `LooseStrategy.validate()` returns `Loose`",
    "  user: `user: Payload` on `GET /u/optional` is not what its guard sets: `OptionalGuard.handleRequest()` can return `null`",
  ],

  "review-scope": [
    "p.ts singleton Inherits (Scope.DEFAULT): not proven: 1 error",
    "  Inherits: `Inherits` becomes request-scoped through `TenantContext` → `REQUEST`, although it is declared `Scope.DEFAULT`",
    "p.ts singleton UsesFactory (Scope.DEFAULT): not proven: 1 error",
    '  UsesFactory: `UsesFactory` becomes request-scoped through `"TENANT"`, although it is declared `Scope.DEFAULT`',
    "p.ts singleton ByProperty (Scope.DEFAULT): not proven: 1 error",
    "  ByProperty: `ByProperty` becomes request-scoped through `TenantContext` → `REQUEST`, although it is declared `Scope.DEFAULT`",
    "p.ts singleton UsesClock (onModuleInit()): not proven: 1 error",
    "  UsesClock: `UsesClock` becomes request-scoped through `Clock` → `RequestClock`, so `onModuleInit` never runs",
    "p.ts singleton Forward (Scope.DEFAULT): not proven: 1 error",
    "  Forward: `Forward` becomes request-scoped through `TenantContext` → `REQUEST`, although it is declared `Scope.DEFAULT`",
    "p.ts singleton ThroughTransient (Scope.DEFAULT): not proven: 1 error",
    "  ThroughTransient: `ThroughTransient` becomes request-scoped through `PerUse` → `TenantContext` → `REQUEST`, although it is declared `Scope.DEFAULT`",
    "p.ts singleton UsesAlias (Scope.DEFAULT): not proven: 1 error",
    '  UsesAlias: `UsesAlias` becomes request-scoped through `"ALIAS"` → `TenantContext` → `REQUEST`, although it is declared `Scope.DEFAULT`',
    "p.ts singleton UsesDataSource (Scope.DEFAULT): proven for 1 provider",
    "p.ts singleton UsesScoped (Scope.DEFAULT): not proven: 1 error",
    '  UsesScoped: `UsesScoped` becomes request-scoped through `"SCOPED"`, although it is declared `Scope.DEFAULT`',
  ],
  "review-config": [
    "app.ts typed-config ConfigModule.forRoot({ validate }) (Env): not proven: 1 error",
    '  this.config.get("PORT", "3000"): `config.get("PORT", "3000")` reads `PORT`, which `Env` types as `number`, with a `string` default',
  ],
  "review-input": [
    "app.ts handler-input handler parameters get their declared types (pack invariant): proven for 1 route",
  ],
  "review-guard": [
    "auth.ts guard-sets-user OptInGuard (AuthenticationGuard): not checked: whether `OptInGuard` sets `request.user` first: it returns `true` under `if (!this.reflector.get<boolean>(REQUIRES_AUTH, context.getHandler()))`, so routes without the mark pass with no user: test the public mark as true: `if (this.reflector.getAllAndOverride(IS_PUBLIC, targets)) return true`",
    "  true: not checked: whether `OptInGuard` sets `request.user` first: it returns `true` under `if (!this.reflector.get<boolean>(REQUIRES_AUTH, context.getHandler()))`, so routes without the mark pass with no user: test the public mark as true: `if (this.reflector.getAllAndOverride(IS_PUBLIC, targets)) return true`",
    "auth.ts guard-sets-user MaybeGuard (AuthenticationGuard): not proven: 1 error",
    "  return true;: `MaybeGuard` lets a request through without setting `request.user`: `return true;`",
    "auth.ts guard-sets-user FalseOnErrorGuard (AuthenticationGuard): proven for 1 route",
    "auth.ts guard-sets-user HelperGuard (AuthenticationGuard): not checked: whether `HelperGuard` sets `request.user` first: `HelperGuard.canActivate` gets the request other than from `switchToHttp().getRequest()`: get the request with `context.switchToHttp().getRequest()` in `canActivate`",
    "  true: not checked: whether `HelperGuard` sets `request.user` first: `HelperGuard.canActivate` gets the request other than from `switchToHttp().getRequest()`: get the request with `context.switchToHttp().getRequest()` in `canActivate`",
    "auth.ts guard-sets-user OptionalJwtGuard (AuthenticationGuard): not checked: whether `OptionalJwtGuard` sets `request.user` first: `OptionalJwtGuard.handleRequest` may return no user without throwing: throw in `handleRequest` when `user` is missing: `if (error || !user) throw error ?? new UnauthorizedException()`",
    "  handleRequest: not checked: whether `OptionalJwtGuard` sets `request.user` first: `OptionalJwtGuard.handleRequest` may return no user without throwing: throw in `handleRequest` when `user` is missing: `if (error || !user) throw error ?? new UnauthorizedException()`",
    "auth.ts guard-sets-user ClearGuard (AuthenticationGuard): not proven: 1 error",
    "  return true;: `ClearGuard` lets a request through without setting `request.user`: `return true;`",
    "main.ts handler-input handler parameters get their declared types (pack invariant): proven for 7 routes",
    "main.ts route-authenticated every route is authenticated or public (pack invariant): not proven: 1 error",
    "  g: `GET /g/open` has no guard stated as authenticating and is not marked public",
  ],

  "review-guard2": [
    "auth.ts singleton JwtStrategy (PassportStrategy): proven for 1 provider",
    "auth.ts current-user-type JwtStrategy.validate() (Payload): not proven: 1 error",
    "  user: `user: Payload` on `GET /g/maps` is not what its guard sets: `Maps.handleRequest()` returns `Admin`",
    "auth.ts guard-sets-user ErrOnly (AuthenticationGuard): not checked: whether `ErrOnly` sets `request.user` first: `ErrOnly.handleRequest` may return no user without throwing: throw in `handleRequest` when `user` is missing: `if (error || !user) throw error ?? new UnauthorizedException()`",
    "  handleRequest: not checked: whether `ErrOnly` sets `request.user` first: `ErrOnly.handleRequest` may return no user without throwing: throw in `handleRequest` when `user` is missing: `if (error || !user) throw error ?? new UnauthorizedException()`",
    "auth.ts guard-sets-user Swallow (AuthenticationGuard): not checked: whether `Swallow` sets `request.user` first: `Swallow.handleRequest` may return no user without throwing: throw in `handleRequest` when `user` is missing: `if (error || !user) throw error ?? new UnauthorizedException()`",
    "  handleRequest: not checked: whether `Swallow` sets `request.user` first: `Swallow.handleRequest` may return no user without throwing: throw in `handleRequest` when `user` is missing: `if (error || !user) throw error ?? new UnauthorizedException()`",
    "auth.ts guard-sets-user Mode (AuthenticationGuard): not checked: whether `Mode` sets `request.user` first: `Mode.handleRequest` may return no user without throwing: throw in `handleRequest` when `user` is missing: `if (error || !user) throw error ?? new UnauthorizedException()`",
    "  handleRequest: not checked: whether `Mode` sets `request.user` first: `Mode.handleRequest` may return no user without throwing: throw in `handleRequest` when `user` is missing: `if (error || !user) throw error ?? new UnauthorizedException()`",
    "auth.ts guard-sets-user Callback (AuthenticationGuard): not checked: whether `Callback` sets `request.user` first: `Callback.handleRequest` may return no user without throwing: throw in `handleRequest` when `user` is missing: `if (error || !user) throw error ?? new UnauthorizedException()`",
    "  handleRequest: not checked: whether `Callback` sets `request.user` first: `Callback.handleRequest` may return no user without throwing: throw in `handleRequest` when `user` is missing: `if (error || !user) throw error ?? new UnauthorizedException()`",
    "auth.ts guard-sets-user Docs (AuthenticationGuard): proven for 1 route",
    "auth.ts guard-sets-user Finally (AuthenticationGuard): proven for 1 route",
    "auth.ts guard-sets-user Awaits (AuthenticationGuard): proven for 1 route",
    "auth.ts guard-sets-user Lenient (AuthenticationGuard): not checked: whether `Lenient` sets `request.user` first: `Lenient.canActivate` returns `(super.canActivate(context) as Promise<boolean>).catch(() => true)`: return `true` or `false` in `canActivate`, after setting `request.user`",
    "  (super.canActivate(context) as Promise<boolean>).catch(() => true): not checked: whether `Lenient` sets `request.user` first: `Lenient.canActivate` returns `(super.canActivate(context) as Promise<boolean>).catch(() => true)`: return `true` or `false` in `canActivate`, after setting `request.user`",
    "auth.ts guard-sets-user Child (AuthenticationGuard): not checked: whether `Child` sets `request.user` first: `Child.handleRequest` may return no user without throwing: throw in `handleRequest` when `user` is missing: `if (error || !user) throw error ?? new UnauthorizedException()`",
    "  handleRequest: not checked: whether `Child` sets `request.user` first: `Child.handleRequest` may return no user without throwing: throw in `handleRequest` when `user` is missing: `if (error || !user) throw error ?? new UnauthorizedException()`",
    "main.ts handler-input handler parameters get their declared types (pack invariant): not proven: 1 error",
    "  user: `user: Payload` on `GET /g/maps` is not what its guard sets: `Maps.handleRequest()` returns `Admin`",
    "main.ts route-authenticated every route is authenticated or public (pack invariant): not proven: 1 error",
    "  h: `GET /g/maps` has no guard stated as authenticating and is not marked public",
  ],
  "review-user2": [
    "app.ts singleton JwtStrategy (PassportStrategy): proven for 1 provider",
    "app.ts current-user-type JwtStrategy.validate() (Payload): not checked: whether `request.user` on `GET /s/me` is what `JwtStrategy.validate()` sets: no guard of a route names it",
    "  request.user: not checked: whether `request.user` on `GET /s/me` is what `JwtStrategy.validate()` sets: no guard of a route names it",
    "app.ts guard-sets-user SessionGuard (AuthenticationGuard): proven for 1 route",
    "app.ts handler-input handler parameters get their declared types (pack invariant): proven for 1 route",
    "app.ts route-authenticated every route is authenticated or public (pack invariant): proven for 1 route",
  ],
};
const REVIEW_FINDINGS: Record<string, Shown[]> = {
  "review-user": [
    {
      at: "EnrichGuard",
      file: "auth.ts",
      hint: "set the user in one place: the strategy's `validate()`, or `EnrichGuard` alone",
      kind: "unknown",
      message:
        "not checked: whether `user: Payload` on `GET /u/enriched` is what its guard sets: `EnrichGuard` also sets `request.user`",
    },
    {
      at: "user",
      file: "c.ts",
      hint: "type `user` as `User`, or return `User` from `JwtStrategy.validate`",
      kind: "problem",
      message:
        "`user: User` on `GET /u/samename` is not what its guard sets: `JwtStrategy.validate()` returns `User` from `payload.ts`",
    },
    {
      at: "user",
      file: "c.ts",
      hint: "type `user` as `Loose`, or return `{ sub: string; email: string }` from `LooseStrategy.validate`",
      kind: "problem",
      message:
        "`user: { sub: string; email: string }` on `GET /u/loose` is not what its guard sets: `LooseStrategy.validate()` returns `Loose`",
    },
    {
      at: "user",
      file: "c.ts",
      hint: 'name the strategy with a string literal: `PassportStrategy(Strategy, "dyn")`',
      kind: "unknown",
      message:
        "not checked: whether `user: Payload` on `GET /u/dyn` is what its guard sets: the strategy name of `DynStrategy` is not a string literal",
    },
    {
      at: "user",
      file: "c.ts",
      hint: "type `user` as `Payload | null`, or throw in `OptionalGuard.handleRequest` when there is no user",
      kind: "problem",
      message:
        "`user: Payload` on `GET /u/optional` is not what its guard sets: `OptionalGuard.handleRequest()` can return `null`",
    },
    {
      at: "user",
      file: "c.ts",
      hint: 'write the strategy name as a string literal: `AuthGuard("jwt")`',
      kind: "unknown",
      message:
        'not checked: whether `user: Payload` on `GET /u/two` is what its guard sets: the strategy name of `AuthGuard(["jwt", "loose"])` is not a string literal',
    },
  ],

  "review-scope": [
    {
      at: "Inherits",
      file: "p.ts",
      hint: "keep per-request data in `AsyncLocalStorage` instead of a request-scoped provider",
      kind: "problem",
      message:
        "`Inherits` becomes request-scoped through `TenantContext` → `REQUEST`, although it is declared `Scope.DEFAULT`",
    },
    {
      at: "UsesFactory",
      file: "p.ts",
      hint: "keep per-request data in `AsyncLocalStorage` instead of a request-scoped provider",
      kind: "problem",
      message:
        '`UsesFactory` becomes request-scoped through `"TENANT"`, although it is declared `Scope.DEFAULT`',
    },
    {
      at: "ByProperty",
      file: "p.ts",
      hint: "keep per-request data in `AsyncLocalStorage` instead of a request-scoped provider",
      kind: "problem",
      message:
        "`ByProperty` becomes request-scoped through `TenantContext` → `REQUEST`, although it is declared `Scope.DEFAULT`",
    },
    {
      at: "UsesClock",
      file: "p.ts",
      hint: "keep per-request data in `AsyncLocalStorage` instead of a request-scoped provider",
      kind: "problem",
      message:
        "`UsesClock` becomes request-scoped through `Clock` → `RequestClock`, so `onModuleInit` never runs",
    },
    {
      at: "Forward",
      file: "p.ts",
      hint: "keep per-request data in `AsyncLocalStorage` instead of a request-scoped provider",
      kind: "problem",
      message:
        "`Forward` becomes request-scoped through `TenantContext` → `REQUEST`, although it is declared `Scope.DEFAULT`",
    },
    {
      at: "ThroughTransient",
      file: "p.ts",
      hint: "keep per-request data in `AsyncLocalStorage` instead of a request-scoped provider",
      kind: "problem",
      message:
        "`ThroughTransient` becomes request-scoped through `PerUse` → `TenantContext` → `REQUEST`, although it is declared `Scope.DEFAULT`",
    },
    {
      at: "UsesAlias",
      file: "p.ts",
      hint: "keep per-request data in `AsyncLocalStorage` instead of a request-scoped provider",
      kind: "problem",
      message:
        '`UsesAlias` becomes request-scoped through `"ALIAS"` → `TenantContext` → `REQUEST`, although it is declared `Scope.DEFAULT`',
    },
    {
      at: "UsesScoped",
      file: "p.ts",
      hint: "keep per-request data in `AsyncLocalStorage` instead of a request-scoped provider",
      kind: "problem",
      message:
        '`UsesScoped` becomes request-scoped through `"SCOPED"`, although it is declared `Scope.DEFAULT`',
    },
  ],
  "review-config": [
    {
      at: "name",
      file: "app.ts",
      hint: "read the key with a string literal",
      kind: "unknown",
      message:
        "not checked: whether `config.get<number>(name)` matches `Env`: the key is not a string literal",
    },
    {
      at: 'this.config.get("PORT", "3000")',
      file: "app.ts",
      hint: "give a `number` default",
      kind: "problem",
      message:
        '`config.get("PORT", "3000")` reads `PORT`, which `Env` types as `number`, with a `string` default',
    },
  ],
  "review-input": [
    {
      at: "status",
      file: "app.ts",
      hint: 'use `@IsIn(["draft", "paid"])`',
      kind: "problem",
      message: '`status` accepts any string, but its type is `"draft" | "paid"`',
    },
  ],
  "review-guard": [
    {
      at: "true",
      file: "auth.ts",
      hint: "test the public mark as true: `if (this.reflector.getAllAndOverride(IS_PUBLIC, targets)) return true`",
      kind: "unknown",
      message:
        "not checked: whether `OptInGuard` sets `request.user` first: it returns `true` under `if (!this.reflector.get<boolean>(REQUIRES_AUTH, context.getHandler()))`, so routes without the mark pass with no user",
    },
    {
      at: "return true;",
      file: "auth.ts",
      hint: "set `request.user` before `return true`, or return `false`",
      kind: "problem",
      message: "`MaybeGuard` lets a request through without setting `request.user`: `return true;`",
    },
    {
      at: "true",
      file: "auth.ts",
      hint: "get the request with `context.switchToHttp().getRequest()` in `canActivate`",
      kind: "unknown",
      message:
        "not checked: whether `HelperGuard` sets `request.user` first: `HelperGuard.canActivate` gets the request other than from `switchToHttp().getRequest()`",
    },
    {
      at: "handleRequest",
      file: "auth.ts",
      hint: "throw in `handleRequest` when `user` is missing: `if (error || !user) throw error ?? new UnauthorizedException()`",
      kind: "unknown",
      message:
        "not checked: whether `OptionalJwtGuard` sets `request.user` first: `OptionalJwtGuard.handleRequest` may return no user without throwing",
    },
    {
      at: "return true;",
      file: "auth.ts",
      hint: "set `request.user` before `return true`, or return `false`",
      kind: "problem",
      message: "`ClearGuard` lets a request through without setting `request.user`: `return true;`",
    },
    {
      at: "g",
      file: "c.ts",
      hint: "add `@UseGuards(OptInGuard)`",
      kind: "problem",
      message: "`GET /g/open` has no guard stated as authenticating and is not marked public",
    },
  ],

  "review-guard2": [
    {
      at: "handleRequest",
      file: "auth.ts",
      hint: "throw in `handleRequest` when `user` is missing: `if (error || !user) throw error ?? new UnauthorizedException()`",
      kind: "unknown",
      message:
        "not checked: whether `ErrOnly` sets `request.user` first: `ErrOnly.handleRequest` may return no user without throwing",
    },
    {
      at: "handleRequest",
      file: "auth.ts",
      hint: "throw in `handleRequest` when `user` is missing: `if (error || !user) throw error ?? new UnauthorizedException()`",
      kind: "unknown",
      message:
        "not checked: whether `Swallow` sets `request.user` first: `Swallow.handleRequest` may return no user without throwing",
    },
    {
      at: "handleRequest",
      file: "auth.ts",
      hint: "throw in `handleRequest` when `user` is missing: `if (error || !user) throw error ?? new UnauthorizedException()`",
      kind: "unknown",
      message:
        "not checked: whether `Mode` sets `request.user` first: `Mode.handleRequest` may return no user without throwing",
    },
    {
      at: "handleRequest",
      file: "auth.ts",
      hint: "throw in `handleRequest` when `user` is missing: `if (error || !user) throw error ?? new UnauthorizedException()`",
      kind: "unknown",
      message:
        "not checked: whether `Callback` sets `request.user` first: `Callback.handleRequest` may return no user without throwing",
    },
    {
      at: "(super.canActivate(context) as Promise<boolean>).catch(() => true)",
      file: "auth.ts",
      hint: "return `true` or `false` in `canActivate`, after setting `request.user`",
      kind: "unknown",
      message:
        "not checked: whether `Lenient` sets `request.user` first: `Lenient.canActivate` returns `(super.canActivate(context) as Promise<boolean>).catch(() => true)`",
    },
    {
      at: "handleRequest",
      file: "auth.ts",
      hint: "throw in `handleRequest` when `user` is missing: `if (error || !user) throw error ?? new UnauthorizedException()`",
      kind: "unknown",
      message:
        "not checked: whether `Child` sets `request.user` first: `Child.handleRequest` may return no user without throwing",
    },
    {
      at: "h",
      file: "c.ts",
      hint: "add `@UseGuards(ErrOnly)`",
      kind: "problem",
      message: "`GET /g/maps` has no guard stated as authenticating and is not marked public",
    },
    {
      at: "user",
      file: "c.ts",
      hint: "type `user` as `Admin`, or return `Payload` from `Maps.handleRequest`",
      kind: "problem",
      message:
        "`user: Payload` on `GET /g/maps` is not what its guard sets: `Maps.handleRequest()` returns `Admin`",
    },
  ],
};

describe("nestjs: the review's cases", { timeout: 60_000 }, () => {
  it.each([
    "review-user",
    "review-guard",
    "review-scope",
    "review-config",
    "review-input",
    "review-guard2",
    "review-user2",
  ])("lists %s's guarantees, and reports each case with its full message", (name) => {
    expect(listed(name)).toEqual(REVIEW_LISTS[name] ?? []);
    expect(shown(check(name), (file) => readFileSync(file, "utf8"))).toEqual(
      REVIEW_FINDINGS[name] ?? [],
    );
  });
});

describe("nestjs: a user type read from its type, not its text", { timeout: 60_000 }, () => {
  it("reads a guard's `NoUser` alias of `null` as `null`", () => {
    const messages = check("user-null-alias").map((finding) => finding.message);
    expect(messages).toEqual([
      "`user: Payload` on `GET /u/refuses` is not what its guard sets: `OptionalGuard.handleRequest()` can return `NoUser`",
    ]);
  });
});

describe(
  "nestjs: the user a strategy sets, by the docs of the NestJS version",
  { timeout: 60_000 },
  () => {
    it("is not checked on a version whose docs stateward has not read", () => {
      const found = check("nest6-user").map((one) => ({ kind: one.kind, message: one.message }));
      expect(found).toEqual([
        {
          kind: "unknown",
          message:
            "not checked: whether `user: User` on `GET /u/me` is what its guard sets: stateward has no evidence for `@nestjs/common@6.11.11`",
        },
      ]);
    });
  },
);
