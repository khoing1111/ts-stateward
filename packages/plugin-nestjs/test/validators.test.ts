import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { check, INPUT_RULES } from "./helpers.js";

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

describe("the DTO rules: reported", () => {
  it("reports `@IsOptional()` on a property whose type excludes `null`, inherited and mapped DTOs included", () => {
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
      // The README says "a valid enum"; whether a numeric enum's names pass, it does not say.
      // With `transform`, `@Type(() => Date)` converts the value: the gap is the missing `@IsDate()`.
      // A decorator written over several lines is shown on one, as it would be written there.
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

describe("the DTO rules: not reported", () => {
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

describe("the DTO rules: outside the versions whose docs were read", () => {
  it("does not check `PartialType` on `null` before NestJS 12, nor a class-validator README not read", () => {
    expect(findings("docs-ranges")).toEqual([]);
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
