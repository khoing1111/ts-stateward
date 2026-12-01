import { defineRule } from "@stateward/core";
import { checkInput } from "./input-rule.js";
import { readFile } from "./read.js";
import type { FileModel } from "./model.js";

const EXPLAIN = `# nestjs/undeclared-fields-accepted

A \`ValidationPipe\` without \`whitelist\` that reads DTOs: a request can carry fields the DTO does not declare, and the handler gets them.

\`\`\`ts example-bad
import { Body, Controller, Module, Post, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { IsString } from "class-validator";

export class CreateUserDto {
  @IsString()
  name!: string;
}

@Controller("users")
export class UsersController {
  @Post()
  create(@Body() body: CreateUserDto) {
    return { ...body };
  }
}

@Module({ controllers: [UsersController] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ transform: true }));
  await app.listen(3000);
}
\`\`\`

Add \`whitelist: true\`; add \`forbidNonWhitelisted: true\` to reject such requests:

\`\`\`ts example-good
import { Body, Controller, Module, Post, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { IsString } from "class-validator";

export class CreateUserDto {
  @IsString()
  name!: string;
}

@Controller("users")
export class UsersController {
  @Post()
  create(@Body() body: CreateUserDto) {
    return { ...body };
  }
}

@Module({ controllers: [UsersController] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(
    new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }),
  );
  await app.listen(3000);
}
\`\`\`

There is no quick fix: \`forbidNonWhitelisted\` rejects requests that worked before, so the choice between removing unknown fields (\`whitelist\`) and rejecting the request (\`forbidNonWhitelisted\`) depends on the clients.

## Why it matters

Without \`whitelist\`, \`ValidationPipe\` validates the declared properties and passes every other field through: \`{ "name": "a", "admin": true }\` reaches a handler typed \`CreateUserDto\` with \`admin\` on it, and a \`repository.save({ ...body })\` writes it. \`whitelist\` removes the undeclared fields; \`forbidNonWhitelisted\` answers 400 instead.

It reports each \`ValidationPipe\` without \`whitelist\` once, at the pipe, with the number of routes whose DTOs it reads and no other pipe with \`whitelist\` covers. A pipe that reads no DTO is not reported.

## What it does not catch

- \`forbidUnknownValues\`, a different option (the eslint plugin \`@darraghor/eslint-plugin-nestjs-typed\` checks it);
- bodies typed with an interface or a type alias, which no pipe validates (\`nestjs/input-type-mismatch\` reports them);
- pipes the rule cannot read (it says so under \`nestjs/input-type-mismatch\`).

## Turn it on or off

\`\`\`ts
rules: { "nestjs/undeclared-fields-accepted": "off" } // or "warning"
\`\`\`
`;

export const undeclaredFieldsAccepted = defineRule<FileModel>({
  kind: "project",
  meta: {
    description:
      "A `ValidationPipe` without `whitelist` that reads DTOs: a request can carry fields the DTO does not declare, and the handler gets them.",
    summary: "a `ValidationPipe` without `whitelist`",
    defaultSeverity: "error",
    tier: "core",
    group: "input",
    explain: EXPLAIN,
  },
  summarize: (ctx) => readFile(ctx),
  check(summaries, ctx) {
    checkInput("nestjs/undeclared-fields-accepted", summaries, ctx);
  },
});
