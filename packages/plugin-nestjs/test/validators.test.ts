import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkFixture } from "@stateward/core/testing";
import { nestjs } from "../src/index.js";
import { check, fixture, INPUT_RULES } from "./helpers.js";

/** Each finding as a test compares it: its rule, kind, severity, the code it points at, its text. */
function findings(name: string): Record<string, string>[] {
  return check(name, INPUT_RULES).map((finding) => ({
    rule: finding.ruleId,
    kind: finding.kind,
    ...(finding.kind === "problem" ? { severity: finding.severity } : {}),
    file: path.basename(finding.location.file),
    at: readFileSync(finding.location.file, "utf8").slice(
      finding.location.start,
      finding.location.end,
    ),
    message: finding.message,
    hint: finding.hint,
  }));
}

describe("the validator rules: reported", () => {
  it("reports what each DTO property accepts beyond its type, inherited and mapped DTOs included", () => {
    expect(findings("validators-flagged")).toEqual([
      {
        rule: "nestjs/optional-allows-null",
        kind: "problem",
        severity: "warning",
        file: "dto.ts",
        at: "CreateProfileDto",
        message: "`@IsOptional()` allows `null` for `nickname`, whose type does not include `null`",
        hint: "add `null` to its type, or use a decorator that skips only `undefined`: `@ValidateIf((_, value) => value !== undefined)`",
      },
      {
        rule: "nestjs/validator-type-mismatch",
        kind: "problem",
        severity: "error",
        file: "dto.ts",
        at: "status",
        message: '`status` accepts any string, but its type is `"draft" | "paid"`',
        hint: 'use `@IsIn(["draft", "paid"])`',
      },
      {
        rule: "nestjs/validator-type-mismatch",
        kind: "problem",
        severity: "error",
        file: "dto.ts",
        at: "role",
        message:
          "`role` has no validator, so `forbidNonWhitelisted` rejects every request that sends it with 400",
        hint: "add a validator for `Role`, for example `@IsEnum(Role)`",
      },
      {
        rule: "nestjs/validator-type-mismatch",
        kind: "problem",
        severity: "error",
        file: "dto.ts",
        at: "address",
        message:
          "`address` is not validated as `Address`: `@ValidateNested()` needs `@Type(() => Address)`",
        hint: "add `@Type(() => Address)` and `@IsObject()`",
      },
      {
        rule: "nestjs/validator-type-mismatch",
        kind: "problem",
        severity: "error",
        file: "dto.ts",
        at: "billing",
        message: "`billing` accepts an array and `undefined`, but its type is `Address`",
        hint: "add `@IsObject()`",
      },
      // The README says "a valid enum"; whether a numeric enum's names pass, it does not say.
      {
        rule: "nestjs/validator-type-mismatch",
        kind: "unknown",
        file: "dto.ts",
        at: "@IsEnum(Level)",
        message:
          "not checked: what `@IsEnum(Level)` accepts: its README does not say whether a numeric enum's names pass",
        hint: "use `@IsIn([Level.Low, Level.High])`",
      },
      {
        rule: "nestjs/validator-type-mismatch",
        kind: "problem",
        severity: "error",
        file: "dto.ts",
        at: "nickname",
        message: "`nickname` accepts `undefined`, but its type is `string`",
        hint: "remove `@IsOptional()`, or declare `nickname` optional",
      },
      {
        rule: "nestjs/validator-type-mismatch",
        kind: "problem",
        severity: "info",
        file: "dto.ts",
        at: "code",
        message: "`code` can never be `number`: its validators reject it",
        hint: "remove `number` from its type, or change its validators",
      },
      // With `transform`, `@Type(() => Date)` converts the value: the gap is the missing `@IsDate()`.
      {
        rule: "nestjs/validator-type-mismatch",
        kind: "problem",
        severity: "error",
        file: "dto.ts",
        at: "sentAt",
        message: "`sentAt` has no `@IsDate()`, so an invalid date passes validation",
        hint: "add `@IsDate()`",
      },
      // A decorator written over several lines is shown on one, as it would be written there.
      {
        rule: "nestjs/validator-type-mismatch",
        kind: "unknown",
        file: "dto.ts",
        at: "@IsIn(\n    AISLES.filter((aisle) => aisle.length > 0)\n      .map((aisle) => aisle.trim())\n      .slice(0),\n  )",
        message:
          "not checked: what `@IsIn(AISLES.filter((aisle) => aisle.length > 0).map((aisle) => aisle.trim()).slice(0))` accepts: its values are not an array literal of literals, or a `const` holding one",
        hint: "write it with `registerDecorator` and a constraint whose `validate` is declared `(value: unknown): value is T`, or compose class-validator decorators with `applyDecorators`",
      },
      {
        rule: "nestjs/validator-type-mismatch",
        kind: "problem",
        severity: "info",
        file: "dto.ts",
        at: "shelf",
        message: '`shelf` can never be `""`: its validators reject it',
        hint: 'remove `""` from its type, or change its validators',
      },
      {
        rule: "nestjs/validator-type-mismatch",
        kind: "problem",
        severity: "error",
        file: "dto.ts",
        at: "count",
        message: "`count` accepts any string, but its type is `number`",
        hint: "use `@IsNumber()`",
      },
      {
        rule: "nestjs/validator-type-mismatch",
        kind: "unknown",
        file: "dto.ts",
        at: "@IsTenantId()",
        message:
          "not checked: what `@IsTenantId()` accepts: its declaration is not a function stateward reads",
        hint: "write it with `registerDecorator` and a constraint whose `validate` is declared `(value: unknown): value is T`, or compose class-validator decorators with `applyDecorators`",
      },
      {
        rule: "nestjs/validator-type-mismatch",
        kind: "problem",
        severity: "error",
        file: "dto.ts",
        at: "tags",
        message: "`tags` accepts any string, but its type is `string[]`",
        hint: "add `@IsArray()`",
      },
      {
        rule: "nestjs/conversion-gives-wrong-value",
        kind: "problem",
        severity: "error",
        file: "dto.ts",
        at: "active",
        message: '`"false"` becomes `true` for `active`: the conversion uses `Boolean("false")`',
        hint: 'convert it explicitly: `@Transform(({ value }) => value === "true" ? true : value === "false" ? false : value)`',
      },
      {
        rule: "nestjs/optional-allows-null",
        kind: "problem",
        severity: "warning",
        file: "dto.ts",
        at: "UpdateNameDto",
        message:
          "`@IsOptional()` allows `null` for `name` and `email`, whose types do not include `null`",
        hint: "add `null` to their types, or pass `{ skipNullProperties: false }` to `PartialType`",
      },
      {
        rule: "nestjs/validator-type-mismatch",
        kind: "problem",
        severity: "error",
        file: "dto.ts",
        at: "sort",
        message: '`sort` accepts any string, but its type is `"asc" | "desc"`',
        hint: 'use `@IsIn(["asc", "desc"])`',
      },
      {
        rule: "nestjs/validator-type-mismatch",
        kind: "problem",
        severity: "error",
        file: "dto.ts",
        at: "kind",
        message: '`kind` accepts any string, but its type is `"a" | "b"`',
        hint: 'use `@IsIn(["a", "b"])`',
      },
      {
        rule: "nestjs/validator-type-mismatch",
        kind: "unknown",
        file: "dto.ts",
        at: "keptKeys()",
        message:
          "not checked: which properties `PickType` keeps: its keys are not an array of string literals",
        hint: "write the keys as an array literal of strings, or a `const` holding one",
      },
    ]);
  });

  it("lists the properties `@IsOptional()` allows `null` for, at the class", () => {
    const nulls = check("validators-flagged", INPUT_RULES).filter(
      (finding) => finding.ruleId === "nestjs/optional-allows-null",
    );
    expect(
      nulls.map((finding) =>
        finding.kind === "problem" ? finding.related.map((related) => related.message) : [],
      ),
    ).toEqual([
      ["`nickname` is declared `string`"],
      ["`name` is declared `string`", "`email` is declared `string`"],
    ]);
  });

  it('reports conversions that turn `"false"` into `true` and an empty number into `0`', () => {
    expect(findings("conversion-flagged")).toEqual([
      {
        rule: "nestjs/conversion-gives-wrong-value",
        kind: "problem",
        severity: "error",
        file: "users.controller.ts",
        at: "active",
        message: '`"false"` becomes `true` for `active`: the conversion uses `Boolean("false")`',
        hint: 'convert it from the raw value: `@Transform(({ obj, key }) => obj[key] === "true" ? true : obj[key] === "false" ? false : obj[key])`',
      },
      {
        rule: "nestjs/conversion-gives-wrong-value",
        kind: "problem",
        severity: "error",
        file: "users.controller.ts",
        at: "page",
        message: '`""` becomes `0` for `page`: the conversion uses `Number("")`',
        hint: 'convert it from the raw value: `@Transform(({ obj, key }) => obj[key] === "" ? undefined : Number(obj[key]))` with `@IsInt()`, or use a parse pipe',
      },
      {
        rule: "nestjs/conversion-gives-wrong-value",
        kind: "problem",
        severity: "error",
        file: "users.controller.ts",
        at: "archived",
        message: '`"false"` becomes `true` for `archived`: the conversion uses `Boolean("false")`',
        hint: 'convert it from the raw value: `@Transform(({ obj, key }) => obj[key] === "true" ? true : obj[key] === "false" ? false : obj[key])`',
      },
      {
        rule: "nestjs/conversion-gives-wrong-value",
        kind: "problem",
        severity: "error",
        file: "users.controller.ts",
        at: "admin",
        message: '`"false"` becomes `true` for `admin`: the conversion uses `Boolean("false")`',
        hint: 'convert it from the raw value: `@Transform(({ obj, key }) => obj[key] === "true" ? true : obj[key] === "false" ? false : obj[key])`',
      },
    ]);
  });

  it("reports a ValidationPipe without whitelist once, with the DTO routes no other pipe covers", () => {
    expect(findings("no-whitelist")).toEqual([
      {
        rule: "nestjs/undeclared-fields-accepted",
        kind: "problem",
        severity: "error",
        file: "main.ts",
        at: "new ValidationPipe({ transform: true })",
        message:
          "`ValidationPipe` has no `whitelist`, so 2 routes accept fields their DTOs do not declare",
        hint: "add `whitelist: true`; add `forbidNonWhitelisted: true` to reject such requests",
      },
    ]);
  });
});

describe("the validator rules: not reported", () => {
  it("accepts the fixes: exact validators, `@Type` with `@IsObject()`, a strict `PartialType`, custom and composed validators", () => {
    expect(findings("validators-correct")).toEqual([]);
  });

  it("accepts conversions that read the request's value", () => {
    expect(findings("conversion-correct")).toEqual([]);
  });
});

describe("nestjs/optional-allows-null: the `skipNullProperties` fix, by the version", () => {
  // The NestJS 12 docs state that `PartialType` skips `null` and what the option does; the docs
  // are tied to the NestJS version, not to that of `@nestjs/mapped-types`.
  it("offers `skipNullProperties` on NestJS 12, whose docs describe it", () => {
    expect(findings("partial-mapped-202")).toEqual([
      {
        rule: "nestjs/optional-allows-null",
        kind: "problem",
        severity: "warning",
        file: "dto.ts",
        at: "UpdateNameDto",
        message: "`@IsOptional()` allows `null` for `name`, whose type does not include `null`",
        hint: "add `null` to its type, or pass `{ skipNullProperties: false }` to `PartialType`",
      },
    ]);
  });
});

describe("the validator rules: outside the versions whose docs were read", () => {
  it("does not check `PartialType` on `null` before NestJS 12, nor a class-validator README not read", () => {
    expect(findings("docs-ranges")).toEqual([
      {
        rule: "nestjs/validator-type-mismatch",
        kind: "unknown",
        file: "dto.ts",
        at: "@IsString()",
        message:
          "not checked: what `@IsString()` accepts: the class-validator README of `0.8.0` was not read",
        hint: "check by hand what it accepts in the project's class-validator version",
      },
      {
        rule: "nestjs/validator-type-mismatch",
        kind: "unknown",
        file: "dto.ts",
        at: "PartialType(CreateNameDto)",
        message:
          "not checked: whether `PartialType` lets `null` through: stateward has no evidence for `@nestjs/common@11.1.7`",
        hint: "check it by hand for this version of `@nestjs/common`",
      },
    ]);
  });
});

describe("nestjs/conversion-gives-wrong-value: `@Transform` after `@Type`", () => {
  const archived = {
    rule: "nestjs/conversion-gives-wrong-value",
    kind: "problem",
    severity: "error",
    file: "main.ts",
    at: "archived",
    message: '`"false"` becomes `true` for `archived`: the conversion uses `Boolean("false")`',
    hint: 'convert it explicitly: `@Transform(({ value }) => value === "true" ? true : value === "false" ? false : value)`',
  };

  // The class-transformer README does not give the order of the two conversions.
  it.each(["conversion-transform", "conversion-transform-old"])(
    "does not check a field whose `@Transform` reads the raw value after `@Type` (%s)",
    (name) => {
      expect(findings(name)).toEqual([
        {
          rule: "nestjs/conversion-gives-wrong-value",
          kind: "unknown",
          file: "main.ts",
          at: "active",
          message:
            'not checked: whether `"false"` becomes `true` for `active`: class-transformer\'s README does not give the order of `@Transform` and `@Type`',
          hint: "convert in `@Transform` alone, from the request's value in `obj[key]`",
        },
        archived,
      ]);
    },
  );
});

describe("nestjs/validator-type-mismatch: `@Validate(Constraint)`", () => {
  it("reads the type its `validate` states, and says when it states none", () => {
    const rule = "nestjs/validator-type-mismatch";
    expect(findings("validate-constraint")).toEqual([
      // `BulkTagDto`: the insight-service code.
      {
        rule,
        kind: "unknown",
        file: "dto.ts",
        at: "@Validate(IsBulkTagChangesConstraint)",
        message:
          "not checked: whether `changes` is validated as `Record<number, BulkTagAction>`: the `validate` of `IsBulkTagChangesConstraint` states no type",
        hint: "declare it as `validate(value: unknown): value is Record<number, BulkTagAction>`",
      },
      // `CheckedBulkTagDto` states the type: no finding. `PlainBulkTagDto` has no constraint.
      {
        rule,
        kind: "problem",
        severity: "error",
        file: "dto.ts",
        at: "changes",
        message:
          "`changes` is a `Record<number, BulkTagAction>`, which class-validator does not validate per value",
        hint: "validate it with a schema such as `z.record(z.string(), ActionSchema)`, or a custom validator",
      },
      // `MetadataDto`: `metadata` and `extra` hold `unknown` and `any` values, so `@IsObject()` is
      // all there is to check; `labels` holds strings nothing checks.
      {
        rule,
        kind: "problem",
        severity: "error",
        file: "dto.ts",
        at: "labels",
        message:
          "`labels` is a `Record<string, string>`, which class-validator does not validate per value",
        hint: "validate it with a schema such as `z.record(z.string(), ActionSchema)`, or a custom validator",
      },
      // `LabelDto`: the constraint states `string`, the property is a `number`.
      {
        rule,
        kind: "problem",
        severity: "error",
        file: "dto.ts",
        at: "label",
        message: "`label` accepts any string, but its type is `number`",
        hint: "use `@IsNumber()`",
      },
      // `RenameTagDto`: a decorator made with `registerDecorator`.
      {
        rule,
        kind: "unknown",
        file: "dto.ts",
        at: "@IsTagName()",
        message:
          "not checked: whether `name` is validated as `string`: the `validate` of `IsTagNameConstraint` states no type",
        hint: "declare it as `validate(value: unknown): value is string`",
      },
    ]);
  });
});

describe("nestjs/validator-type-mismatch: an add-on", () => {
  it("is off under `recommended` until `nestjs/validator-type-mismatch` is listed", () => {
    const { findings } = checkFixture(fixture("validators-flagged"), [nestjs()]);
    expect(findings.filter((one) => one.ruleId === "nestjs/validator-type-mismatch")).toEqual([]);
  });
});

describe("nestjs/validator-type-mismatch: `whitelist` without `forbidNonWhitelisted`", () => {
  it("says a property with no validator is removed, not rejected", () => {
    expect(
      check("validators-whitelist", ["nestjs/validator-type-mismatch"]).map((one) => one.message),
    ).toEqual(["`bio` has no validator, so `whitelist` removes it and it is always `undefined`"]);
  });
});
