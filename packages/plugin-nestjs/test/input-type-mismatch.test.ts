import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { check, INPUT_RULES, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

const VALIDATE_FIX = "use a DTO class with class-validator decorators";

function findings(name: string): Shown[] {
  return shown(check(name, INPUT_RULES), (file) => readFileSync(file, "utf8"));
}

function problem(at: string, message: string, hint: string): Partial<Shown> {
  return { kind: "problem", at, message, hint };
}

describe("nestjs/input-type-mismatch: reported", () => {
  it("reports each parameter whose type differs from what Nest passes, with its fix", () => {
    expect(findings("flagged")).toMatchObject([
      problem(
        "id",
        "`id` is declared `number` but Nest passes it as a string",
        'add `ParseIntPipe`: `@Param("id", ParseIntPipe)`',
      ),
      problem(
        "page",
        "`page` is declared `number` but Nest passes it as a string",
        'add `ParseIntPipe`: `@Query("page", new ParseIntPipe({ optional: true }))`',
      ),
      problem(
        "active",
        "`active` is declared `boolean` but Nest passes it as a string",
        'add `ParseBoolPipe`: `@Query("active", ParseBoolPipe)`',
      ),
      problem(
        "id",
        '`@Param("id")` is not in the route path `/users/items/:userId`, so `id` is always `undefined`',
        'use `@Param("userId")`',
      ),
      problem(
        "body",
        "`body` is typed with the interface `CreateUserBody`, so `ValidationPipe` does not validate it",
        VALIDATE_FIX,
      ),
      problem(
        "body",
        "`body` is typed with the type alias `UserAlias`, so `ValidationPipe` does not validate it",
        VALIDATE_FIX,
      ),
      problem(
        "body",
        "`body` is typed `Inner | TenantDto`, which TypeScript emits as `Object`, so `ValidationPipe` does not validate it",
        "type it with one DTO class: TypeScript emits a union as `Object`",
      ),
      problem(
        "body",
        "`body` is typed with an object type, so `ValidationPipe` does not validate it",
        VALIDATE_FIX,
      ),
      problem(
        "items",
        "`items` is typed as an array, so `ValidationPipe` does not validate it",
        "use `new ParseArrayPipe({ items: Inner })`",
      ),
      problem(
        "age",
        '`age` is read with `@Body("age")`, so `ValidationPipe` does not validate it',
        VALIDATE_FIX,
      ),
      problem(
        "user",
        "`user` is typed with the interface `CreateUserBody`, so `ValidationPipe` does not validate it",
        VALIDATE_FIX,
      ),
      problem(
        "tenant",
        "`tenant` is read with the custom decorator `@Tenant()`, so `ValidationPipe` does not validate it",
        "set `validateCustomDecorators: true` on the pipe",
      ),
      problem(
        "query",
        "`active` is a string in the query string, so `@IsBoolean()` rejects every request",
        'convert `active` explicitly: `@Transform(({ value }) => value === "true" ? true : value === "false" ? false : value)`',
      ),
      problem(
        "query",
        "`page` is a string in the query string, so `@IsInt()` rejects every request",
        "add `@Type(() => Number)` to `page`",
      ),
      problem(
        "body",
        "`width` is a string in multipart form data, so `@IsInt()` rejects every request",
        "add `@Type(() => Number)` to `width`",
      ),
    ]);
  });

  // The docs say `transform` converts a number string to a number; what it gives for any other
  // string, for a boolean, and for a type the compiler emits as `Object`, they do not say.
  it("does not check what `transform` gives for a value the docs do not cover, read through a `setupApp(app)` function and a `const`", () => {
    expect(findings("transform")).toEqual([
      {
        kind: "unknown",
        file: "items.controller.ts",
        at: "id",
        message:
          "not checked: what `transform` gives `id` for a value that is not a number: the NestJS docs do not say",
        hint: "add `ParseIntPipe`, which answers 400 for a value it cannot convert",
      },
      {
        kind: "unknown",
        file: "items.controller.ts",
        at: "u",
        message:
          "not checked: what `transform` gives `u`: TypeScript emits its type as `Object`, and the NestJS docs do not say",
        hint: "add `ParseIntPipe`, which answers 400 for a value it cannot convert",
      },
      {
        kind: "unknown",
        file: "items.controller.ts",
        at: "flag",
        message:
          "not checked: what `transform` gives `flag` as a boolean: the NestJS docs do not say",
        hint: "add `ParseBoolPipe`, which answers 400 for a value it cannot convert",
      },
    ]);
  });

  it("does not check on a NestJS version whose docs stateward has not read", () => {
    expect(findings("nest6")).toEqual([
      {
        kind: "unknown",
        file: "users.controller.ts",
        at: "id",
        message:
          "not checked: whether Nest passes `id` as a string: stateward has no evidence for `@nestjs/common@6.11.11`",
        hint: "check it by hand for this version of `@nestjs/common`",
      },
      {
        kind: "unknown",
        file: "users.controller.ts",
        at: "other",
        message:
          'not checked: what `@Param("other")` reads: stateward has no evidence for `@nestjs/common@6.11.11`',
        hint: "check it by hand for this version of `@nestjs/common`",
      },
      {
        kind: "unknown",
        file: "users.controller.ts",
        at: "page",
        message:
          "not checked: what `ParseIntPipe` gives `page`: stateward has no evidence for `@nestjs/common@6.11.11`",
        hint: "check it by hand for this version of `@nestjs/common`",
      },
      {
        kind: "unknown",
        file: "users.controller.ts",
        at: "form",
        message:
          "not checked: whether `FileInterceptor` makes the body multipart form data: stateward has no evidence for `@nestjs/common@6.11.11`",
        hint: "check it by hand for this version of `@nestjs/common`",
      },
      {
        kind: "unknown",
        file: "users.controller.ts",
        at: "body",
        message:
          "not checked: whether `ValidationPipe` validates `body`: stateward has no evidence for `@nestjs/common@6.11.11`",
        hint: "check it by hand for this version of `@nestjs/common`",
      },
    ]);
  });

  it("does not check whether a microservice serves HTTP on a NestJS version whose docs stateward has not read", () => {
    expect(findings("nest6-microservice")).toEqual([
      {
        kind: "unknown",
        file: "main.ts",
        at: "NestFactory.createMicroservice(WorkerModule)",
        message:
          "not checked: whether the app of `NestFactory.createMicroservice` serves HTTP: stateward has no evidence for `@nestjs/common@6.11.11`",
        hint: "check it by hand for this version of `@nestjs/common`",
      },
    ]);
  });

  it("reports the DTO routes no ValidationPipe runs for once, at the app, listing them", () => {
    expect(findings("no-pipe")).toEqual([
      {
        kind: "problem",
        file: "main.ts",
        at: "NestFactory.create(AppModule)",
        message: "no `ValidationPipe` runs for 2 routes, so their DTOs are not validated",
        hint: "add `app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))`",
      },
      {
        kind: "unknown",
        file: "orders.controller.ts",
        at: "dto",
        message:
          "not checked: what `OwnValidationPipe` gives `dto`: it runs for every parameter of the route",
        hint: "apply `OwnValidationPipe` to the parameters it is for, so stateward reads what its `transform` returns",
      },
    ]);
    const [app] = check("no-pipe", INPUT_RULES).filter((one) => one.kind === "problem");
    expect(app?.kind === "problem" ? app.related.map((related) => related.message) : []).toEqual([
      "`POST /orders` reads `dto` as `CreateOrderDto`",
      "`GET /orders` reads `query` as `SearchOrdersDto`",
    ]);
  });

  it("asks for validators first when the DTOs no `ValidationPipe` runs for have properties without one", () => {
    // `whitelist` strips a property with no validator, and `forbidNonWhitelisted` rejects it.
    expect(findings("no-pipe-no-validators").filter((one) => one.file === "main.ts")).toEqual([
      {
        kind: "problem",
        file: "main.ts",
        at: "NestFactory.create(AppModule)",
        message: "no `ValidationPipe` runs for 4 routes, so their DTOs are not validated",
        hint: "add validators to `CreateArticleDto` and 2 more DTOs, then `app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))`",
      },
    ]);
  });

  it("says a body without a DTO class arrives unvalidated when no `ValidationPipe` runs, not that a pipe skips it", () => {
    const fix = (name: string): string =>
      `add a \`ValidationPipe\` with a DTO class for \`${name}\`, on the route or globally`;
    const unvalidated = (route: string): string =>
      `no \`ValidationPipe\` runs for \`${route}\`, so \`body\` arrives as the client sent it, unvalidated`;
    expect(findings("no-pipe-plain-body")).toEqual([
      {
        kind: "problem",
        file: "unsubscribe.controller.ts",
        at: "body",
        message: unvalidated("POST /unsubscribe"),
        hint: fix("body"),
      },
      {
        kind: "problem",
        file: "unsubscribe.controller.ts",
        at: "body",
        message: unvalidated("POST /unsubscribe/confirm"),
        hint: fix("body"),
      },
    ]);
  });

  it("points at the DTO field a multipart or query finding is about", () => {
    const [upload] = check("flagged", INPUT_RULES).filter((finding) =>
      finding.message.startsWith("`width`"),
    );
    expect(upload).toMatchObject({
      kind: "problem",
      severity: "error",
      related: [{ message: "`width` is declared here" }],
    });
  });
});

describe("nestjs/input-type-mismatch: not reported", () => {
  it("accepts parse pipes, DTO classes, `@Type`, `ParseArrayPipe`, a path that has the name and a body declared `unknown`", () => {
    expect(findings("correct")).toEqual([]);
  });

  it("accepts a query DTO number under implicit conversion without `transform`", () => {
    // Converted before validation. What the handler then gets with `whitelist` and no
    // `transform`, the NestJS docs do not say: the empty value becoming `0` is not checked.
    expect(findings("implicit-no-transform")).toMatchObject([
      {
        kind: "unknown",
        file: "reports.controller.ts",
        at: "page",
        message:
          "not checked: whether `page` is converted: the NestJS docs do not say what `ValidationPipe` gives without `transform`",
      },
    ]);
  });

  it("accepts a ValidationPipe given as an `APP_PIPE` provider", () => {
    expect(findings("app-pipe")).toEqual([]);
  });

  it("reads a project subclass of `ValidationPipe` given as `APP_PIPE`, with its `super` options", () => {
    expect(findings("app-pipe-subclass")).toEqual([
      {
        kind: "unknown",
        file: "orders.controller.ts",
        at: "page",
        message:
          "not checked: what `transform` gives `page` for a value that is not a number: the NestJS docs do not say",
        hint: "add `ParseIntPipe`, which answers 400 for a value it cannot convert",
      },
    ]);
  });
});

describe("nestjs/input-type-mismatch: not checked", () => {
  it("says once that a `StandardSchemaValidationPipe` subclass is not read, and reports no missing `ValidationPipe`", () => {
    expect(findings("app-pipe-schema")).toEqual([
      {
        kind: "unknown",
        file: "main.ts",
        at: "GlobalValidationPipe",
        message:
          "not checked: what `GlobalValidationPipe` gives the handlers: stateward does not read the schemas it validates against",
        hint: "validate the parameter with `ValidationPipe` and a class-validator DTO class",
      },
    ]);
  });

  it("says so when the build emits no decorator metadata, and still checks the path", () => {
    expect(findings("metadata-off")).toEqual([
      {
        kind: "unknown",
        file: "accounts.controller.ts",
        at: "AccountsController",
        message:
          "not checked: what `AccountsController`'s handlers receive: the build does not emit decorator metadata",
        hint: "turn on `emitDecoratorMetadata` and `experimentalDecorators` in tsconfig.json; without them `ValidationPipe` validates no parameter",
      },
      {
        kind: "problem",
        file: "accounts.controller.ts",
        at: "owner",
        message:
          '`@Param("owner")` is not in the route path `/accounts/by-owner/:ownerId`, so `owner` is always `undefined`',
        hint: 'use `@Param("ownerId")`',
      },
    ]);
  });

  it("says what to write for pipe options, a conditional pipe, an untyped custom pipe and a pipe given by a call", () => {
    expect(findings("unread")).toEqual([
      {
        kind: "unknown",
        file: "main.ts",
        at: "pipeOptions()",
        message:
          "not checked: the options of the `ValidationPipe`: they are not an object literal or a `const` holding one",
        hint: "write them as an object literal, or a `const` holding one, with `true` or `false` for each option",
      },
      {
        kind: "unknown",
        file: "main.ts",
        at: "app.useGlobalPipes(new ValidationPipe({ whitelist: true }))",
        message: "not checked: whether `useGlobalPipes` runs: it is called under a condition",
        hint: "call `useGlobalPipes` in every case, in the function that creates the app",
      },
      {
        kind: "unknown",
        file: "notes.controller.ts",
        at: "id",
        message:
          "not checked: what `LooseIdPipe` gives `id`: its `transform` has no declared return type",
        hint: "declare the return type of `LooseIdPipe.transform`",
      },
      {
        kind: "problem",
        file: "notes.controller.ts",
        at: "days",
        message: "`days` is declared `number` but `TimezoneValidator` gives `string`",
        hint: "declare `days` as `string`, or use a pipe that gives `number`",
      },
      {
        kind: "unknown",
        file: "notes.controller.ts",
        at: "id",
        message:
          "not checked: what `LooseIdPipe` gives `id`: its `transform` has no declared return type",
        hint: "declare the return type of `LooseIdPipe.transform`",
      },
      {
        kind: "unknown",
        file: "notes.controller.ts",
        at: "pickPipe()",
        message:
          "not checked: what the pipe does to the value: it is neither a pipe class nor `new` with one",
        hint: "use a pipe class, or `new` with one, written where it is applied",
      },
    ]);
  });
});

describe("nestjs/input-type-mismatch: custom parameter decorators", () => {
  it("reports a decorator that returns request input, passes one that returns what a guard set, and says when its factory is not read", () => {
    const notValidated = (name: string, decorator: string) =>
      problem(
        name,
        `\`${name}\` is read with the custom decorator \`${decorator}\`, so \`ValidationPipe\` does not validate it`,
        "set `validateCustomDecorators: true` on the pipe",
      );
    const unread = (name: string, decorator: string, reason: string) => ({
      kind: "unknown",
      file: "main.ts",
      at: name,
      message: `not checked: whether \`${decorator}\` gives \`${name}\` request input: ${reason}`,
      hint: "if it returns request input, set `validateCustomDecorators: true` on the pipe",
    });
    expect(findings("custom-decorators")).toEqual([
      { ...notValidated("filter", "@Filter()"), file: "main.ts" },
      { ...notValidated("locale", "@Locale()"), file: "main.ts" },
      unread("whole", "@Whole()", "its factory returns more than a property of the request"),
      unread("elsewhere", "@Elsewhere()", "its factory is not a function of the project"),
    ]);
  });
});

describe("nestjs/input-type-mismatch: the route path of `@Param`", () => {
  it("includes `RouterModule.register` paths and named wildcards", () => {
    expect(findings("route-paths")).toEqual([
      {
        kind: "problem",
        file: "members.ts",
        at: "teamId",
        message:
          '`@Param("teamId")` is not in the route path `/orgs/:orgId/members/:id/team`, so `teamId` is always `undefined`',
        hint: 'use `@Param("orgId")` or `@Param("id")`',
      },
      {
        kind: "unknown",
        file: "members.ts",
        at: "name",
        message:
          'not checked: whether `@Param("name")` is in the route path: `/files/legacy/(.*)` has a pattern whose names stateward does not read',
        hint: "name each parameter of the path: `:id`, or `*path` for a wildcard",
      },
    ]);
  });

  it("is not checked when the `RouterModule` routes are not read, unless the parts read have the name", () => {
    const found = findings("route-paths-unread");
    expect(found.map((one) => one.at)).toEqual(["orgId", "teamId", "name"]);
    expect(found[0]).toEqual({
      kind: "unknown",
      file: "members.ts",
      at: "orgId",
      message:
        'not checked: whether `@Param("orgId")` is in the route path: the routes of `RouterModule.register(routes())` are not read',
      hint: "write the routes of `RouterModule.register` as an array literal with string paths",
    });
  });
});

describe("nestjs/input-type-mismatch: a number field of the query string", () => {
  it("rejects only the requests that send an optional field", () => {
    expect(findings("query-optional")).toEqual([
      {
        kind: "problem",
        file: "main.ts",
        at: "query",
        message:
          "`page` is a string in the query string, so `@IsInt()` rejects every request that sends `page`",
        hint: "add `@Type(() => Number)` to `page`",
      },
      {
        kind: "problem",
        file: "main.ts",
        at: "query",
        message: "`size` is a string in the query string, so `@IsInt()` rejects every request",
        hint: "add `@Type(() => Number)` to `size`",
      },
    ]);
  });
});

describe("nestjs/input-type-mismatch: a class of the platform", () => {
  it("is not checked: the docs do not say whether `ValidationPipe` validates a `Date`", () => {
    expect(findings("body-date")).toEqual([
      {
        kind: "unknown",
        file: "main.ts",
        at: "at",
        message:
          "not checked: whether `ValidationPipe` validates `at`: the NestJS docs do not say whether it validates a `Date`",
        hint: "type the parameter with a DTO class, or check by hand what the pipe does with it",
      },
    ]);
  });
});

describe("nestjs/input-type-mismatch: how a parameter decorator is written", () => {
  it("reads a key held in a `const` or an enum, and the pipes and schema of an options object", () => {
    expect(findings("param-options")).toEqual([
      {
        kind: "problem",
        file: "main.ts",
        at: "id",
        message: "`id` is declared `number` but Nest passes it as a string",
        hint: 'add `ParseIntPipe`: `@Param("id", ParseIntPipe)`',
      },
      {
        kind: "problem",
        file: "main.ts",
        at: "page",
        message: "`page` is declared `number` but Nest passes it as a string",
        hint: 'add `ParseIntPipe`: `@Query("page", ParseIntPipe)`',
      },
      {
        kind: "unknown",
        file: "main.ts",
        at: "{ schema: pageSchema }",
        message:
          "not checked: what the parameter's `schema` lets through: stateward does not read schemas",
        hint: "validate the parameter with a parse pipe, or with a DTO class and `ValidationPipe`",
      },
    ]);
  });
});

describe("nestjs/input-type-mismatch: a parse pipe whose result the docs do not state", () => {
  it("is not checked", () => {
    expect(findings("parse-undocumented")).toEqual([
      {
        kind: "unknown",
        file: "main.ts",
        at: "ratio",
        message:
          "not checked: what `ParseFloatPipe` gives `ratio`: the NestJS docs list the pipe but do not say what it returns",
        hint: "check by hand what `ParseFloatPipe` gives `ratio`",
      },
    ]);
  });
});

describe("nestjs/input-type-mismatch: `DefaultValuePipe`", () => {
  // The docs say it gives the default for a missing value; that it also replaces `NaN` they do not.
  it("does not check what a transforming pipe gives before it", () => {
    expect(findings("default-value")).toEqual([
      {
        kind: "unknown",
        file: "tags.controller.ts",
        at: "limit",
        message:
          "not checked: what `transform` gives `limit` for a value that is not a number: the NestJS docs do not say",
        hint: "add `ParseIntPipe`, which answers 400 for a value it cannot convert",
      },
      {
        kind: "unknown",
        file: "tags.controller.ts",
        at: "page",
        message:
          "not checked: what `transform` gives `page` for a value that is not a number: the NestJS docs do not say",
        hint: "add `ParseIntPipe`, which answers 400 for a value it cannot convert",
      },
    ]);
  });

  it("reports a value that is sent, which it passes as a string, with the docs' fix", () => {
    expect(findings("default-value-plain")).toEqual([
      {
        kind: "problem",
        file: "tags.controller.ts",
        at: "limit",
        message: "`limit` is declared `number` but Nest passes it as a string when it is sent",
        hint: "add `ParseIntPipe` after `DefaultValuePipe`",
      },
    ]);
  });
});
