import { defineRule } from "@stateward/core";
import { checkInput } from "./input-rule.js";
import { readFile } from "./read.js";
import type { FileModel } from "./model.js";

const EXPLAIN = `# nestjs/optional-allows-null

\`@IsOptional()\` on a property of a JSON body DTO whose type does not include \`null\`: \`@IsOptional()\` allows \`null\`.

\`\`\`ts example-bad
import { Body, Controller, Module, Patch, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { IsEmail, IsOptional, IsString } from "class-validator";

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsEmail()
  email?: string;
}

@Controller("users")
export class UsersController {
  @Patch()
  update(@Body() body: UpdateUserDto) {
    return body.name?.trim();
  }
}

@Module({ controllers: [UsersController] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
  await app.listen(3000);
}
\`\`\`

Skip only \`undefined\`, or say in the type that \`null\` is a value the handler gets:

\`\`\`ts example-good
import { Body, Controller, Module, Patch, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { IsEmail, IsOptional, IsString, ValidateIf } from "class-validator";

export class UpdateUserDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  name?: string;

  @IsOptional()
  @IsEmail()
  email?: string | null;
}

@Controller("users")
export class UsersController {
  @Patch()
  update(@Body() body: UpdateUserDto) {
    return body.name?.trim();
  }
}

@Module({ controllers: [UsersController] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
  await app.listen(3000);
}
\`\`\`

There is no quick fix: the choice between adding \`null\` to the type and skipping only \`undefined\` depends on whether the client sends \`null\` to clear the field.

## Why it matters

\`@IsOptional()\` skips every other validator of the property when the value is \`null\` or \`undefined\`. A JSON body can send \`{ "name": null }\`: it passes, and the handler reads \`null\` from a property typed \`string | undefined\`, so \`body.name?.trim()\` is fine but \`body.name.length\` after a \`!== undefined\` check throws. A query string or a form cannot carry \`null\`, so only JSON bodies are reported.

On NestJS 12, \`PartialType\` from \`@nestjs/mapped-types\` skips validation for \`null\` as well as \`undefined\`, as the NestJS docs state, so an update DTO made with it lets \`null\` through for each property; \`PartialType(CreateUserDto, { skipNullProperties: false })\` skips only \`undefined\`. The docs of earlier versions, and those of \`@nestjs/swagger\`, say only that the properties become optional: whether \`null\` passes there is "not checked".

It reports one finding per DTO class, at the class, with the properties listed.

## What it does not catch

- \`null\` that reaches the handler in other ways: \`@Allow()\`, a property with no validator under no \`whitelist\` (\`nestjs/validator-type-mismatch\` reports those);
- DTOs read through a custom pipe;
- how the eslint plugin \`@darraghor/eslint-plugin-nestjs-typed\` overlaps: its \`all-properties-have-explicit-defined\` checks \`@IsOptional()\` against \`?\`, not \`null\`.

## Turn it on or off

\`\`\`ts
rules: { "nestjs/optional-allows-null": "off" } // or "error"
\`\`\`
`;

export const optionalAllowsNull = defineRule<FileModel>({
  kind: "project",
  meta: {
    description:
      "`@IsOptional()` on a property of a JSON body DTO whose type does not include `null`: `@IsOptional()` allows `null`.",
    summary: "`@IsOptional()` allows `null` for a property whose type does not include it",
    defaultSeverity: "warning",
    tier: "core",
    group: "input",
    explain: EXPLAIN,
  },
  summarize: (ctx) => readFile(ctx),
  check(summaries, ctx) {
    checkInput("nestjs/optional-allows-null", summaries, ctx);
  },
});
