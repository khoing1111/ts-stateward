import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { check, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

const RULE = ["nestjs/convention/unauthenticated-route"];
const ADD_GUARD = "add `@UseGuards(JwtAuthGuard)`, or mark it public: `@Public()`";

function findings(name: string): Shown[] {
  return shown(check(name, RULE), (file) => readFileSync(file, "utf8"));
}

describe("nestjs/convention/unauthenticated-route: reported", () => {
  it.each(["guards-global", "guards-global-renamed"])(
    "with a global authentication guard on one app of two, reports each route the other serves without one (%s)",
    (name) => {
      expect(findings(name)).toEqual([
        {
          kind: "problem",
          file: "health.controller.ts",
          at: "@Public()",
          message:
            "`@Public()` on `HealthController` is ignored: `JwtAuthGuard` reads it with `get` on the handler only",
          hint: "use `reflector.getAllAndOverride(IS_PUBLIC, [context.getHandler(), context.getClass()])`",
        },
        {
          kind: "problem",
          file: "users.controller.ts",
          at: "remove",
          message:
            "`DELETE /users/:id` has no guard stated as authenticating and is not marked public",
          hint: ADD_GUARD,
        },
        {
          kind: "problem",
          file: "users.controller.ts",
          at: "me",
          message: "`GET /users/me` has no guard stated as authenticating and is not marked public",
          hint: ADD_GUARD,
        },
        {
          kind: "problem",
          file: "users.controller.ts",
          at: "request.user",
          message:
            "`request.user` is always `undefined` on `GET /users/me`: no authentication guard or middleware sets it",
          hint: "add the authentication guard",
        },
        {
          kind: "problem",
          file: "users.controller.ts",
          at: "profile",
          message:
            "`GET /users/profile` has no guard stated as authenticating and is not marked public",
          hint: ADD_GUARD,
        },
        {
          kind: "problem",
          file: "users.controller.ts",
          at: "user",
          message:
            "`@CurrentUser()` is always `undefined` on `GET /users/profile`: no authentication guard or middleware sets it",
          hint: "add the authentication guard",
        },
        {
          kind: "unknown",
          file: "users.controller.ts",
          at: "dynamic",
          message:
            "not checked: whether `guards[0] ?? JwtAuthGuard` authenticates `GET /users/dynamic`: it is not a guard class or `AuthGuard(…)`",
          hint: "pass the guard class, or `AuthGuard(…)`, to `@UseGuards` by name",
        },
      ]);
    },
  );

  it("without a global guard, reports each route the stated guard does not cover", () => {
    expect(findings("guards-flagged")).toEqual([
      {
        kind: "problem",
        file: "health.controller.ts",
        at: "@Public()",
        message:
          "`@Public()` on `HealthController` is ignored: `JwtAuthGuard` reads it with `get` on the handler only",
        hint: "use `reflector.getAllAndOverride(IS_PUBLIC, [context.getHandler(), context.getClass()])`",
      },
      {
        kind: "problem",
        file: "users.controller.ts",
        at: "remove",
        message:
          "`DELETE /users/:id` has no guard stated as authenticating and is not marked public",
        hint: ADD_GUARD,
      },
      {
        kind: "problem",
        file: "users.controller.ts",
        at: "me",
        message: "`GET /users/me` has no guard stated as authenticating and is not marked public",
        hint: ADD_GUARD,
      },
      {
        kind: "problem",
        file: "users.controller.ts",
        at: "request.user",
        message:
          "`request.user` is always `undefined` on `GET /users/me`: no authentication guard or middleware sets it",
        hint: "add the authentication guard",
      },
      {
        kind: "problem",
        file: "users.controller.ts",
        at: "profile",
        message:
          "`GET /users/profile` has no guard stated as authenticating and is not marked public",
        hint: ADD_GUARD,
      },
      {
        kind: "problem",
        file: "users.controller.ts",
        at: "user",
        message:
          "`@CurrentUser()` is always `undefined` on `GET /users/profile`: no authentication guard or middleware sets it",
        hint: "add the authentication guard",
      },
      {
        kind: "unknown",
        file: "users.controller.ts",
        at: "dynamic",
        message:
          "not checked: whether `guards[0] ?? JwtAuthGuard` authenticates `GET /users/dynamic`: it is not a guard class or `AuthGuard(…)`",
        hint: "pass the guard class, or `AuthGuard(…)`, to `@UseGuards` by name",
      },
    ]);
  });
});

describe("nestjs/convention/unauthenticated-route: not reported", () => {
  it("accepts a global guard, public marks read on the class, base controllers and a marked guard", () => {
    expect(findings("guards-correct")).toEqual([]);
  });
});

describe("nestjs/convention/unauthenticated-route: nothing stated", () => {
  // A guard that is not marked, and a Passport guard, authenticate by their names and code only:
  // the rule does not read that, so it says nothing, not even "not checked".
  it("reports nothing when no guard is stated as authenticating", () => {
    expect(findings("guards-unknown")).toEqual([]);
    expect(findings("guards-passport-only")).toEqual([]);
  });
});

describe("nestjs/convention/unauthenticated-route: the request user", () => {
  // The docs name `property` but do not say what it does: no read of the user is reported.
  it("does not check the request user where `PassportModule.register({ property })` names it", () => {
    const users = findings("guards-property").filter(
      (one) => one.file === "users.controller.ts" && one.message.includes("`request."),
    );
    expect(users.filter((one) => one.kind === "problem")).toEqual([]);
    expect(users[0]).toEqual({
      kind: "unknown",
      file: "users.controller.ts",
      at: "request.user",
      message:
        "not checked: whether `request.user` is set on `GET /users/me`: the NestJS docs do not describe the `property` of `PassportModule.register`",
      hint: "check by hand which request property holds the user",
    });
  });

  it("does not report a read a middleware of the project may set: not checked", () => {
    const hint = "add the authentication guard to the route, or set the user in the guard";
    const users = findings("guards-middleware").filter(
      (one) => one.file === "users.controller.ts" && one.kind === "unknown",
    );
    expect(users.slice(0, 2)).toEqual([
      {
        kind: "unknown",
        file: "users.controller.ts",
        at: "request.user",
        message:
          "not checked: whether `request.user` is set on `GET /users/me`: the middleware `SessionMiddleware` sets it, on routes stateward does not read",
        hint,
      },
      {
        kind: "unknown",
        file: "users.controller.ts",
        at: "user",
        message:
          "not checked: whether `@CurrentUser()` is set on `GET /users/profile`: the middleware `SessionMiddleware` sets it, on routes stateward does not read",
        hint,
      },
    ]);
  });
});

describe("nestjs/convention/unauthenticated-route: bounded follows", () => {
  it("is not checked for a guard further below `AuthGuard` than stateward follows", () => {
    expect(findings("deep-guard")).toEqual([
      {
        kind: "unknown",
        file: "main.ts",
        at: "nine",
        message:
          "not checked: whether `G9` authenticates `GET /deep/nine`: stateward follows base classes up to 8 levels",
        hint: "state the guard nearer to the route: fewer base classes or decorators between them",
      },
    ]);
  });
});

describe("nestjs/convention/unauthenticated-route: a public mark counts only when it sets `true`", () => {
  it("reports a route marked with `false`, and leaves one whose value is not read not checked", () => {
    expect(findings("guards-public-value")).toEqual([
      {
        kind: "problem",
        file: "app.ts",
        at: "listClosed",
        message:
          "`GET /items/closed` has no guard stated as authenticating and is not marked public",
        hint: "add `@UseGuards(SessionGuard)`, or mark it public: `@Public()`",
      },
      {
        kind: "unknown",
        file: "app.ts",
        at: "listMaybe",
        message:
          "not checked: whether `@PublicIf(open)` marks `GET /items/maybe` public: the value it sets is not read",
        hint: "give the decorator the literal `true` as the value it sets",
      },
    ]);
  });
});
