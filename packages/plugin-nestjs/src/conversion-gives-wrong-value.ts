import { defineRule } from "@stateward/core";
import { checkInput } from "./input-rule.js";
import { readFile } from "./read.js";
import type { FileModel } from "./model.js";

const EXPLAIN = `# nestjs/conversion-gives-wrong-value

A DTO property whose conversion gives the wrong value: class-transformer turns \`"false"\` into \`true\` for a \`boolean\`, an empty query value into \`0\` for a \`number\`.

\`\`\`ts example-bad
import { Controller, Get, Module, Query, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { IsBoolean } from "class-validator";

export class ListUsersDto {
  @IsBoolean()
  active!: boolean;
}

@Controller("users")
export class UsersController {
  @Get()
  list(@Query() query: ListUsersDto) {
    return query.active;
  }
}

@Module({ controllers: [UsersController] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  await app.listen(3000);
}
\`\`\`

Implicit conversion has already turned \`value\` into a boolean when \`@Transform\` runs, so convert the raw request value, \`obj[key]\`, yourself:

\`\`\`ts example-good
import { Controller, Get, Module, Query, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Transform } from "class-transformer";
import { IsBoolean } from "class-validator";

export class ListUsersDto {
  @Transform(({ obj, key }) => (obj[key] === "true" ? true : obj[key] === "false" ? false : obj[key]))
  @IsBoolean()
  active!: boolean;
}

@Controller("users")
export class UsersController {
  @Get()
  list(@Query() query: ListUsersDto) {
    return query.active;
  }
}

@Module({ controllers: [UsersController] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  await app.listen(3000);
}
\`\`\`

There is no quick fix: the choice between \`@Transform(({ value }) => value === "true")\` and a parse pipe depends on the values the client sends.

## Why it matters

\`enableImplicitConversion\` and \`@Type(() => Boolean)\` convert with \`Boolean(value)\`, and any non-empty string is \`true\`: \`?active=false\` reaches the handler as \`true\`, and \`@IsBoolean()\` passes it. The same holds for a JSON body that sends \`"false"\`. For a \`number\` in a query or a multipart form, implicit conversion uses \`Number(value)\`: \`?page=\` becomes \`0\` and passes \`@IsInt()\`.

It reports, for each DTO class a \`ValidationPipe\` reads as a body or a query, when the handler gets the converted object (\`transform: true\`, or validator options such as \`whitelist\`):

- a \`boolean\` property with \`@Type(() => Boolean)\`, or with implicit conversion and no conversion of its own;
- a \`number\` property in a query or a multipart form, with implicit conversion and no conversion of its own.

A \`@Transform\` that reads \`obj\` (\`({ obj, key }) => …\`) is a conversion of its own; one that reads only \`value\` gets the value implicit conversion has already converted, and is not. class-transformer runs \`@Transform\` after \`@Type\` (0.3.1 and later), so a \`@Type(() => Boolean)\` field whose \`@Transform\` reads \`obj[key]\` is not reported; with a class-transformer version stateward has no evidence for, it is "not checked".

## What it does not catch

- \`@Type(() => Number)\`, which also turns an empty value into \`0\` (it is the usual fix for numbers in a query, so it is not reported);
- \`NaN\` from \`transform: true\` on a route parameter (\`nestjs/input-type-mismatch\` reports it);
- conversions inside a custom pipe.

## Turn it on or off

\`\`\`ts
rules: { "nestjs/conversion-gives-wrong-value": "off" } // or "warning"
\`\`\`
`;

export const conversionGivesWrongValue = defineRule<FileModel>({
  kind: "project",
  meta: {
    description:
      'A DTO property whose conversion gives the wrong value: class-transformer turns `"false"` into `true` for a `boolean`, an empty query value into `0` for a `number`.',
    summary: "a DTO property whose conversion gives the wrong value",
    defaultSeverity: "error",
    tier: "core",
    group: "input",
    explain: EXPLAIN,
  },
  summarize: (ctx) => readFile(ctx),
  check(summaries, ctx) {
    checkInput("nestjs/conversion-gives-wrong-value", summaries, ctx);
  },
});
