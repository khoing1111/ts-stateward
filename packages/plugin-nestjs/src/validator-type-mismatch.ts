import type { OffByDefault } from "@stateward/core";
import { defineRule, option, offByDefaultText } from "@stateward/core";
import { checkInput } from "./input-rule.js";
import { readFile } from "./read.js";
import type { FileModel } from "./model.js";

/** Off by default since 1.3: 10 of 15 of its findings checked on real projects were right. */
const OFF_BY_DEFAULT: OffByDefault = { since: "1.3", right: 10, checked: 15 };

const EXPLAIN = `# nestjs/validator-type-mismatch

A DTO property whose class-validator decorators accept values its type does not allow: \`@IsString()\` on \`"draft" | "paid"\`, a property with no validator, a nested object without \`@Type\`.

\`\`\`ts example-bad
import { Body, Controller, Module, Post, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { IsString } from "class-validator";

export class CreateInvoiceDto {
  @IsString()
  status!: "draft" | "paid";

  note!: string;
}

@Controller("invoices")
export class InvoicesController {
  @Post()
  create(@Body() body: CreateInvoiceDto) {
    return body.status;
  }
}

@Module({ controllers: [InvoicesController] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
  await app.listen(3000);
}
\`\`\`

Use the validator that accepts exactly the type, and give every property one:

\`\`\`ts example-good
import { Body, Controller, Module, Post, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { IsIn, IsString } from "class-validator";

export class CreateInvoiceDto {
  @IsIn(["draft", "paid"])
  status!: "draft" | "paid";

  @IsString()
  note!: string;
}

@Controller("invoices")
export class InvoicesController {
  @Post()
  create(@Body() body: CreateInvoiceDto) {
    return body.status;
  }
}

@Module({ controllers: [InvoicesController] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
  await app.listen(3000);
}
\`\`\`

There is no quick fix: the choice between a narrower validator and a wider type depends on the values the client may send. \`stateward routes\` lists what each DTO property accepts.

## Why it matters

\`ValidationPipe\` checks a body against the DTO's decorators, not against its types. \`@IsString()\` on \`status: "draft" | "paid"\` lets \`"other"\` through, and the handler's \`switch\` on \`status\` gets a value outside its type. A property with no validator accepts anything, or, under \`whitelist\`, is removed: the handler always reads \`undefined\` from a property typed \`string\`.

It reports, for each DTO class a \`ValidationPipe\` reads as a body or a query, and the classes of their nested properties:

- validators that accept a value the type does not allow: any string for a union of literals, the names of a numeric enum under \`@IsEnum\`, \`undefined\` under \`@IsOptional()\` on a required property, \`undefined\` and arrays under \`@ValidateNested()\`;
- a property with no validator: it accepts any value, or, under \`whitelist\`, a required one is always \`undefined\`; with \`forbidNonWhitelisted\` too, a request that sends it is rejected with 400 (NestJS docs, Validation, Stripping properties, NestJS 7 to 12; a version outside that range is "not checked");
- \`@ValidateNested()\` without \`@Type(() => Address)\`: the nested object is a plain object and is not validated;
- a property typed as a union of object shapes (\`CardPayment | BankPayment\`) whose validators accept a value that matches none of them, such as \`@ValidateNested()\` with \`@Type(() => BasePayment)\`, or \`@IsObject()\`: class-transformer builds one class, so the fields of the other members are never validated. \`@Type(() => Base, { discriminator: { property: "kind", subTypes: [...] } })\` builds the matching member;
- a property typed \`Record<string, Action>\` (or with an index signature) and validated with \`@IsObject()\` or \`@ValidateNested()\`: class-validator does not validate a record's values, so \`{ x1: { type: "nope" }, x2: 5 }\` passes \`@IsObject()\`, and \`@ValidateNested({ each: true })\` rejects even a valid record. A record whose values are \`unknown\` or \`any\` (\`Record<string, unknown>\`) with \`@IsObject()\` is not reported: there is nothing to validate per value, and \`@IsObject()\` checks the object;
- as info, a member of the type that the validators always reject (\`number\` in \`string | number\` under \`@IsString()\`).

It reads class-validator's decorators by what each accepts as the class-validator README of the project's version describes it (\`@IsOptional()\` skips every other validator for \`null\` and \`undefined\`, \`@IsDefined()\` included); a decorator the README does not describe, or a version whose README was not read (before 0.9.1, after 0.15.1), is "not checked". It reads \`extends\`, and \`PartialType\`, \`PickType\`, \`OmitType\` and \`IntersectionType\` from \`@nestjs/mapped-types\` and \`@nestjs/swagger\` as the NestJS docs describe them (\`PartialType\` makes every property optional). A decorator of the project counts as a validator when it composes class-validator decorators with \`applyDecorators\`, or calls \`registerDecorator\` or \`ValidateBy\`; its constraint states what it accepts with a type predicate, \`validate(value: unknown): value is Slug\`. \`@Validate(Constraint)\` reads its constraint the same way, and then a \`Record\` property is judged by the type the constraint states. A constraint class counts when it implements class-validator's \`ValidatorConstraintInterface\`; a \`validate\` that states no type makes the property "not checked". A decorator of any other kind is not a validator. Validators narrower than the type (\`@IsEmail()\` on a \`string\`) are not reported.

\`null\` that \`@IsOptional()\` lets through is \`nestjs/optional-allows-null\`'s finding, not this rule's.

## When it says “not checked”

- a decorator from a package other than class-validator that may validate, or a project decorator that is not a function it can read;
- a custom constraint whose \`validate\` states no type predicate, or a constraint class that does not implement \`ValidatorConstraintInterface\`;
- \`@ValidateIf\` with a condition other than \`value !== undefined\`;
- \`@IsIn\` with values that are not an array literal, \`@IsEnum\` of an enum declared in a package;
- \`PickType\` or \`OmitType\` with keys that are not string literals, a base class from a package.

## What it does not catch

- an optional property that \`whitelist\` removes, or that \`forbidNonWhitelisted\` rejects when sent: its type allows \`undefined\`;
- optional properties meant to exclude each other (set one, or the other): the type does not say so;
- a body parameter typed \`Record<string, Action>\` itself, with no DTO class: no validator runs on it, and no rule reports it yet;
- validation groups, \`always\`, \`skipMissingProperties\` and the other options that change which validators run;
- what a refinement checks beyond the type (\`@Min(1)\`, \`@IsEmail()\`);
- DTOs read through a custom pipe, or with \`@Body("name")\` (\`nestjs/input-type-mismatch\` reports those);
- how the eslint plugin \`@darraghor/eslint-plugin-nestjs-typed\` overlaps: its rules check each decorator on its own; this rule checks only DTOs a \`ValidationPipe\` reads, with the pipe's options.

## Getting the best from it

A property checked against a fixed set of values but typed \`string\` or \`number\` (\`@IsIn(["draft", "paid"])\` on \`status: string\`) holds only those values, and its type does not say so. The \`closedSets\` option reports it, so the type can name the values: \`"draft" | "paid"\`, or \`(typeof STATUSES)[number]\` for a list declared \`as const\` and passed to \`@IsIn(STATUSES)\`. It reads \`@IsIn\` with an array literal or a \`const\` holding one, and \`@IsEnum\` of an enum of the project; a list it cannot read is "not checked", as above.

## Turn it on or off

${offByDefaultText(OFF_BY_DEFAULT)}

\`\`\`ts
addons: ["nestjs/validator-type-mismatch"]
rules: { "nestjs/validator-type-mismatch": "warning" } // on, as a warning
rules: { "nestjs/validator-type-mismatch": ["error", { closedSets: true }] } // also report a fixed set of values typed wider
\`\`\`
`;

const OPTIONS = {
  closedSets: option.boolean({
    default: false,
    description:
      "Also report a property whose validators accept a fixed set of values (`@IsIn([...])`, `@IsEnum(E)`) but whose type is wider (`string`, `number`).",
  }),
};

export const validatorTypeMismatch = defineRule<FileModel, typeof OPTIONS>({
  kind: "project",
  meta: {
    description:
      'A DTO property whose class-validator decorators accept values its type does not allow: `@IsString()` on `"draft" | "paid"`, a property with no validator, a nested object without `@Type`.',
    summary: "a DTO property whose validators accept more than its type",
    defaultSeverity: "error",
    tier: "addon",
    addon: "validator-type-mismatch",
    offByDefault: OFF_BY_DEFAULT,
    group: "input",
    options: OPTIONS,
    explain: EXPLAIN,
  },
  summarize: (ctx) => readFile(ctx),
  check(summaries, ctx) {
    checkInput("nestjs/validator-type-mismatch", summaries, ctx, {
      closedSets: ctx.options.closedSets,
    });
  },
});
