# @stateward/plugin-nestjs

The `nestjs` pack of [stateward](https://github.com/khoing1111/ts-stateward#readme), for NestJS. It finds handler parameters whose declared type differs from what Nest passes them: a `number` that arrives as a string, a body `ValidationPipe` does not validate, a DTO field that every multipart or query request fails, a `@Param` name missing from the route path. In DTO classes, it finds validators that accept more than a property's type, `@IsOptional()` letting `null` through, conversions that turn `"false"` into `true`, and a `ValidationPipe` without `whitelist`.

Beyond the input, it finds routes no authentication guard runs for and that are not marked public, a body `@HttpCode(204)` drops, singletons (Passport strategies, `@Cron` classes, lifecycle hooks) that a request-scoped dependency makes request-scoped, `onModuleDestroy` and other shutdown hooks that never run because the app does not call `enableShutdownHooks()`, and `ConfigService` reads the validated config type does not back. An add-on reports singletons whose methods keep state between requests.

The pack is experimental: its findings have not yet been measured on enough real projects. It reads the app's pipes and guards from source, and says "not checked" where it cannot.

## Contents

- [Turn it on](#turn-it-on)
- [See every route](#see-every-route)
- [Rules](#rules)

<!-- generated:setup -->

## Turn it on

```bash
npm install --save-dev stateward @stateward/plugin-nestjs
```

```ts
// stateward.config.ts
import { defineConfig } from "stateward";
import { nestjs } from "@stateward/plugin-nestjs";

export default defineConfig({
  plugins: [nestjs()],
  preset: "recommended", // or "strict"
});
```

`npx stateward init` writes this for you. A preset turns on the core and coverage rules; without one
no rule is on.

One rule's severity (`error`, `warning`, `info` or `off`), and its options, go under `rules`:

```ts
rules: {
  "nestjs/config-type-mismatch": "warning",
  // a severity and options; this option is at its default, the rule's page lists them all
  "nestjs/validator-type-mismatch": ["error", { closedSets: false }],
},
```

Add-on rules stay off until you list their add-on:

```ts
addons: ["nestjs/delete-returns-404", "nestjs/error-becomes-500", "nestjs/stateful-singleton", "nestjs/validator-type-mismatch"],
```

- `nestjs/delete-returns-404`: `delete-returns-404`
- `nestjs/error-becomes-500`: `error-becomes-500`
- `nestjs/stateful-singleton`: `stateful-singleton`
- `nestjs/validator-type-mismatch`: `validator-type-mismatch`

Every key of the config: [config.md](https://github.com/khoing1111/ts-stateward/blob/main/docs/user/config.md).

<!-- /generated:setup -->

## See every route

`npx stateward routes` lists every route: its method and path, the guards and pipes that run, what each parameter receives against its declared type, and what each property of a DTO accepts. `--format json` gives the same as rows.

```text
GET /api/items/:id  ItemsController.find  src/items.controller.ts:15
  guards: JwtAuthGuard (global, authenticates)
  pipes: ValidationPipe (global: transform, whitelist)
  parameters:
    id  @Param("id")  number  receives number (NaN for a non-number)  nestjs/input-type-mismatch

POST /api/items  ItemsController.create  src/items.controller.ts:25
  guards: JwtAuthGuard (global, authenticates)
  pipes: ValidationPipe (global: transform, whitelist)
  parameters:
    body  @Body()  CreateItemDto  receives validated by ValidationPipe
      name    string            accepts string
      status  "draft" | "paid"  accepts string  nestjs/validator-type-mismatch
```

<!-- generated:rules -->

## Rules

| Rule | What it finds | Details | Kind | `recommended` | `strict` |
| --- | --- | --- | --- | --- | --- |
| [config-type-mismatch](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/nestjs/config-type-mismatch.md) | a `ConfigService` read the validated config type does not back | A `ConfigService` read that the config's validated type does not back: `get<T>` with a `T` other than the type's, or, as info, a `get("KEY")` on an untyped `ConfigService`, which returns `any`. | Core | error | error |
| [guard-ignores-class-decorator](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/nestjs/guard-ignores-class-decorator.md) | a controller decorator its guards read only from the handler | A metadata decorator on a NestJS controller class that every guard of its routes reads only from the handler (`reflector.get(KEY, context.getHandler())`): the routes run without it. | Core | error | error |
| [convention/unauthenticated-route](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/nestjs/convention/unauthenticated-route.md) | a NestJS route that no stated authentication guard covers and that is not marked public | A NestJS route that no guard the project states as authenticating covers and that is not marked public. Also a public decorator the guard ignores, and `request.user` read on a route with no guard. | Convention | error | error |
| [conversion-gives-wrong-value](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/nestjs/conversion-gives-wrong-value.md) | a DTO property whose conversion gives the wrong value | A DTO property whose conversion gives the wrong value: class-transformer turns `"false"` into `true` for a `boolean`, an empty query value into `0` for a `number`. | Core | error | error |
| [input-type-mismatch](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/nestjs/input-type-mismatch.md) | a NestJS handler parameter whose declared type differs from what Nest passes | A NestJS handler parameter whose declared type differs from the value Nest passes: a string for a `number`, a body no pipe validates. | Core | error | error |
| [optional-allows-null](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/nestjs/optional-allows-null.md) | `@IsOptional()` allows `null` for a property whose type does not include it | `@IsOptional()` on a property of a JSON body DTO whose type does not include `null`: `@IsOptional()` allows `null`. | Core | warning | warning |
| [undeclared-fields-accepted](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/nestjs/undeclared-fields-accepted.md) | a `ValidationPipe` without `whitelist` | A `ValidationPipe` without `whitelist` that reads DTOs: a request can carry fields the DTO does not declare, and the handler gets them. | Core | error | error |
| [validator-type-mismatch](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/nestjs/validator-type-mismatch.md) | a DTO property whose validators accept more than its type | A DTO property whose class-validator decorators accept values its type does not allow: `@IsString()` on `"draft" \| "paid"`, a property with no validator, a nested object without `@Type`. | Add-on `validator-type-mismatch` | error | error |
| [shutdown-hooks-not-enabled](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/nestjs/shutdown-hooks-not-enabled.md) | an app with shutdown hooks that does not call `enableShutdownHooks()` | A NestJS app whose providers or modules have `onModuleDestroy`, `beforeApplicationShutdown` or `onApplicationShutdown`, and that does not call `enableShutdownHooks()`: on SIGTERM those hooks never run. | Core | error | error |
| [singleton-becomes-request-scoped](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/nestjs/singleton-becomes-request-scoped.md) | a provider that must be a singleton made request-scoped by a dependency | A NestJS provider that must be a singleton (a Passport strategy, a class with `@Cron`, a gateway before NestJS 12, a class with lifecycle hooks, or one declared `Scope.DEFAULT`) that a request-scoped dependency makes request-scoped. | Core | error | error |
| [stateful-singleton](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/nestjs/stateful-singleton.md) | a singleton provider whose methods keep state between calls | A NestJS provider that is one instance for all requests and whose methods keep state between calls: they set a field, change a collection the class creates, or write a module variable. | Add-on `stateful-singleton` | warning | warning |
| [body-dropped-by-204](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/nestjs/body-dropped-by-204.md) | a handler with `@HttpCode(204)` that returns a value | A NestJS handler with `@HttpCode(204)` that returns a value: a 204 response has no body, so the value is never sent. | Core | warning | warning |
| [delete-returns-404](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/nestjs/delete-returns-404.md) | a delete route that can answer 404 where deletes succeed on a missing resource | A `@Delete` route that can answer 404, in a project whose deletes succeed when the resource is already gone: turning on the add-on states that convention. | Add-on `delete-returns-404` | error | error |
| [error-becomes-500](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/nestjs/error-becomes-500.md) | an error a route can throw that NestJS answers with 500 | An error a NestJS route handler can throw that is neither an `HttpException` nor caught by an exception filter of the route: NestJS answers it with 500 Internal Server Error. | Add-on `error-becomes-500` | error | error |

**Core** rules are on in every preset. **Coverage** rules point at code whose types do not say
enough for stateward to check it; they are info under `recommended` and errors under `strict`.
**Convention** rules check a team convention, not a fact about the code: they stay off until the
config sets `conventions: true` or names the rule under `rules`; a convention rule that reads only what the project states is on, and silent until the project states something. **Add-on** rules stay off until
you list their add-on in `addons`. The table shows the severity of both once they are on. A rule marked (heuristic) judges from patterns in the code, not only from types, so
it can be wrong and is never an error unless you make it one.

Each rule's page shows an example with what stateward prints for it, the fix, why it matters, what it misses, and its options. The pack's page: [docs/packs/nestjs.md](https://github.com/khoing1111/ts-stateward/blob/main/docs/packs/nestjs.md). Every pack's rules: [the rules index](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/README.md).

<!-- /generated:rules -->
