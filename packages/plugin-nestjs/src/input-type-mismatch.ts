import { defineRule } from "@stateward/core";
import { authOf } from "./auth.js";
import { currentUserFindings } from "./current-user.js";
import type { FileModel } from "./model.js";
import { projectOf, reportAll } from "./project.js";
import { readFile } from "./read.js";
import { invariantAt } from "./stated.js";

const EXPLAIN = `# nestjs/input-type-mismatch

A NestJS handler parameter whose declared type differs from the value Nest passes: a string for a \`number\`, a body no pipe validates.

\`\`\`ts example-bad
import { Body, Controller, Get, Module, Param, Post, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

interface CreateUserBody {
  name: string;
}

@Controller("users")
export class UsersController {
  @Get(":id")
  find(@Param("id") id: number) {
    return { next: id + 1 };
  }

  @Post()
  create(@Body() body: CreateUserBody) {
    return body.name;
  }
}

@Module({ controllers: [UsersController] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
  await app.listen(3000);
}
\`\`\`

Convert \`id\` with a pipe, and type the body with a DTO class that \`ValidationPipe\` validates:

\`\`\`ts example-good
import { Body, Controller, Get, Module, Param, ParseIntPipe, Post, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { IsString } from "class-validator";

class CreateUserDto {
  @IsString()
  name!: string;
}

@Controller("users")
export class UsersController {
  @Get(":id")
  find(@Param("id", ParseIntPipe) id: number) {
    return { next: id + 1 };
  }

  @Post()
  create(@Body() body: CreateUserDto) {
    return body.name;
  }
}

@Module({ controllers: [UsersController] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
  await app.listen(3000);
}
\`\`\`

There is no quick fix: the choice between a parse pipe and a DTO class depends on the parameter. \`stateward routes\` lists every route with what each parameter receives.

## Why it matters

TypeScript checks a handler against its declared parameter types, but Nest decides the values at run time, from the pipes and the decorator metadata \`tsc\` writes. Nothing compares the two. With \`@Param("id") id: number\` and no pipe, \`id\` is the string \`"41"\` and \`id + 1\` is \`"411"\`. An interface has no runtime form, so \`ValidationPipe\` lets \`{ name: 5, admin: true }\` through to a body typed \`CreateUserBody\`.

It reports:

- a \`number\` or \`boolean\` route or query parameter with no converting pipe and no \`transform\`: Nest passes a string. A \`DefaultValuePipe\` gives its default only for a missing value, so a value that is sent is still a string;
- a body \`ValidationPipe\` does not validate. The pipe decides by the type TypeScript writes into the decorator metadata: it validates a class and skips the native types \`Object\`, \`String\`, \`Number\`, \`Boolean\` and \`Array\`. An interface, a type alias, a union (\`Dto | undefined\` too), an object type, \`Record<string, unknown>\`, \`Partial<Dto>\` and an interface from a package are all written as \`Object\`, so a body typed with one is reported, read with \`@Body()\` or \`@Body("name")\` alike (a body declared \`unknown\` or \`any\` takes any value, so it is not reported); or a DTO behind a custom decorator whose factory reads \`request.body\`, \`request.query\`, \`request.params\` or \`request.headers\` while \`validateCustomDecorators\` is off. A custom decorator that returns another property of the request (\`request.user\`, a value a guard or a middleware set) gives no input, and is not reported;
- a DTO on a multipart route or read with \`@Query()\` whose \`number\` or \`boolean\` field has a validator such as \`@IsInt()\` and no \`@Type(() => Number)\` or implicit conversion: the field is a string there, so every request that sends the field is rejected (every request, without \`@IsOptional()\`);
- a parameter whose pipe gives a value its declared type does not take, as the type checker compares them: \`@Param("id", ParseIntPipe) id: string\` gets a number. What the pipe gives is the documented output of a Nest pipe (\`number | undefined\` with \`optional: true\`), what a project pipe's \`transform\` is declared to return (awaited), or the output a package pipe's types declare (\`PipeTransform<string, Date>\`). Only the last pipe of the parameter is compared, since it gives the handler its value;
- a \`@Param("id")\` whose name is not in the route path: the value is always \`undefined\`. The path includes the global prefix, a \`RouterModule.register\` path for the module that declares the controller, and named wildcards (\`*path\`, \`{*path}\`);
- DTO parameters on routes no \`ValidationPipe\` runs for: one finding at the \`NestFactory.create\` call, with the routes listed.
- a body typed without a DTO class (an interface, an object type, a union) on a route no \`ValidationPipe\` runs for: it arrives as the client sent it, unvalidated, and the fix is a \`ValidationPipe\` with a DTO class, on the route or globally.

It reads the app's pipeline from source: \`app.useGlobalPipes(…)\` in the file that calls \`NestFactory.create\` (directly, through a \`const\`, or in a function the app is passed to, such as \`setupApp(app)\`), \`APP_PIPE\` providers, a class of the project that extends \`ValidationPipe\` (with the options its constructor passes to \`super\`), \`@UsePipes\` on the controller and the method, the pipes on each parameter, and file interceptors. The app is a \`NestFactory.create\` call that serves HTTP: it calls \`listen\` or \`init\`, or the app leaves the function that creates it. An app created with \`{ preview: true }\`, or only to read config or run seeds (\`app.get(…)\`, then \`close()\`), is left out. Decorators are recognised by where they are declared (\`@nestjs/common\`, \`class-validator\`, through the project's own re-exports too), not by name.

What Nest's own pipes do is taken only from the NestJS documentation, for the versions whose documentation states it (the Nest version comes from the installed \`@nestjs/common\`):

- path and query parameters arrive as strings (Validation, NestJS 7 to 12);
- \`transform: true\` converts a number string to a number for a parameter declared \`number\` (Validation, 7 to 12);
- \`ValidationPipe\` skips the native types and validates a class; interfaces and generics have no metadata it can validate (Pipes and Validation, 7 to 12);
- \`ValidationPipe\` does not validate the value of a custom decorator unless \`validateCustomDecorators\` is set (Custom decorators, 8 to 12);
- \`DefaultValuePipe\` gives its default for a missing value (Pipes, 7 to 12);
- \`ParseIntPipe\`, \`ParseBoolPipe\`, \`ParseArrayPipe\`, \`ParseUUIDPipe\` and \`ParseFilePipe\` give a number, a boolean, an array, a UUID string and the uploaded file, or answer 400 (Pipes, Validation, File upload);
- a parse pipe with \`optional: true\` lets a missing value through, so the handler gets \`undefined\` (Pipes, 12);
- \`@Param(key)\` reads \`req.params[key]\` (Controllers, 7 to 12).

Anything the documentation does not state is "not checked".

The pack is experimental: its findings have not yet been measured on enough real projects.

## When it says “not checked”

- the NestJS version is not known, or is outside the versions whose documentation states the behaviour (7 to 12; 8 to 12 for custom decorators);
- what \`transform\` gives a \`number\` parameter for a value that is not a number, a \`boolean\` parameter, or a parameter whose type TypeScript emits as \`Object\` (\`number | undefined\`): the documentation does not say;
- a parameter with \`ParseFloatPipe\`, \`ParseEnumPipe\` or \`ParseDatePipe\`: the documentation lists them but does not say what they return;
- a parameter whose decorator options give a \`schema\` (\`@Query("q", { schema })\`): stateward does not read schemas;
- the build does not emit decorator metadata (\`emitDecoratorMetadata\` off): \`ValidationPipe\` then sees no parameter type;
- the options of a \`ValidationPipe\` are not an object literal or a \`const\` holding one;
- \`useGlobalPipes\` runs under a condition, or a global pipe is a class of the project;
- a global pipe is \`StandardSchemaValidationPipe\` or extends it: it validates against schemas, which stateward does not read;
- an \`APP_PIPE\` provider uses \`useFactory\` or \`useExisting\`;
- a custom pipe's \`transform\` has no declared return type;
- a custom pipe's declared output still holds a type parameter, or is \`any\` or \`unknown\` (\`PipeTransform<string, T[]>\`, \`transform<T>(value: T): T\`): the value it gives is not known from its types;
- a parse pipe has \`optional: true\` and the NestJS version is not 12, whose documentation states what it gives;
- a pipe is a class from a package whose types declare its output as \`any\`, \`unknown\` or a type parameter with no default: stateward reads the output its types declare (\`PipeTransform<string, Date>\`, or what \`transform\` is declared to return), never the package's code;
- a pipe given by a call that is not to a function of the project returning \`new\` with one class, or whose \`return\`s give that class different options: a factory such as \`const IdPipe = () => new ParseIntPipe()\` is read as the pipe it returns;
- a custom decorator gives a DTO, and its factory is not a function of the project or returns more than a property of the request (the whole request, a helper's result);
- a pipe of the project runs for the whole controller or method (\`@UsePipes(new OwnPipe())\`);
- no \`NestFactory.create\` call that serves HTTP is in the project, or several apps that do set different global pipes;
- a route path is not a string literal, has a pattern whose names are not read (an unnamed \`*\`, a regex group), or a \`RouterModule.register\` call is not read, for the \`@Param\` name check, when the parts that are read do not have the name;
- a body typed \`Date\`, \`Buffer\` or another class of the platform: the documentation does not say whether \`ValidationPipe\` validates one;
- a class extended through more than 8 classes of the project, past what stateward follows.

## What it does not catch

- what a DTO's validators accept beyond the type of each field (\`@IsString()\` on a union of literals, a field with no validator, nested objects without \`@Type\`): \`nestjs/validator-type-mismatch\` reports it;
- \`@Headers("x")\` typed \`number\`: Nest passes a string, and no pipe applies to headers;
- a DTO under a \`ValidationPipe\` without \`transform\`: the handler gets the plain object, not an instance;
- guards, interceptors other than file interceptors, and responses;
- builds with SWC, which writes its own metadata;
- routes registered by packages or outside controllers.

## Turn it on or off

\`\`\`ts
rules: { "nestjs/input-type-mismatch": "off" } // or "warning"
\`\`\`
`;

export const inputTypeMismatch = defineRule<FileModel>({
  kind: "project",
  meta: {
    description:
      "A NestJS handler parameter whose declared type differs from the value Nest passes: a string for a `number`, a body no pipe validates.",
    summary: "a NestJS handler parameter whose declared type differs from what Nest passes",
    defaultSeverity: "error",
    tier: "core",
    group: "input",
    explain: EXPLAIN,
  },
  summarize: (ctx) => readFile(ctx),
  check(summaries, ctx) {
    const { files, model } = projectOf(summaries);
    // Every finding stands against the invariant "what a handler receives is what its types say",
    // but an info, which is a weaker signal; a current-user finding also against the strategies.
    const at = invariantAt(files, model.routes);
    const against = at === undefined ? {} : { against: [at] };
    for (const unread of model.unknowns) ctx.unknown({ ...unread, ...against });
    for (const problem of model.appProblems) ctx.report({ ...problem, ...against });
    for (const route of model.routes) {
      for (const view of route.params) {
        for (const problem of view.problems) {
          ctx.report(problem.severity === "info" ? problem : { ...problem, ...against });
        }
        for (const unread of view.unknowns) ctx.unknown({ ...unread, ...against });
      }
    }
    reportAll(ctx, currentUserFindings(files, authOf(files, model.routes).routes, at));
  },
});
