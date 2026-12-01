// What NestJS and the libraries around it do, as data. Every rule of the pack reads its library
// knowledge here; none keeps its own list. Each entry rests on a contract, of one of two kinds:
// - a behaviour taken from a documentation page (docs.nestjs.com, the class-validator and
//   class-transformer READMEs) carries the range of versions whose documentation states it
//   (`range`, `Stated`, `Versioned`); outside it, the case is "not checked";
// - the name of a package's export (`ROUTE_DECORATORS`, `PARAM_DECORATORS`,
//   `VALIDATION_PIPE_OWN_OPTIONS`, `REQUEST.getRequest`, `CUSTOM_VALIDATION`, `APP_TYPES`, the
//   pipe names) is matched by its declaration in the package's types (`.d.ts`), which are their
//   own contract for each version, so it carries no range. A table of names whose behaviour a
//   page states (`VALIDATION_PIPE_SKIPS`, `DEFAULT_VALUE_PIPE`, `MAPPED_TYPES`, `SHUTDOWN_HOOKS`)
//   is read through the `DOCUMENTED` entry or `Stated` fact that carries its range.
// A behaviour no contract states is not here, and the case it would decide is "not checked".
//
// The docs.nestjs.com pages are those of its repository at 68da2b2f (2026-11-26); a range starts at
// the NestJS major that was current when the page first said it, read from the repository's
// history (NestJS 8 docs from 2021-07, 9 from 2022-07, 10 from 2023-06, 11 from 2024-12, 12 from
// 2026-06). The READMEs are those of each release tag.
import { packageVersionOf, unread, versionSatisfies } from "@stateward/core";
import type { Unread } from "@stateward/core";
import type { DocumentedKey, HttpMethod, ParsePipeName, Source } from "./model.js";

/** Where a fact comes from: a declaration file, or a documentation page and its words. */
export type Evidence = string;

// ---- decorators ------------------------------------------------------------------------------

/** A route decorator of `@nestjs/common`: the method it serves; its first argument is the path. */
export const ROUTE_DECORATORS: Readonly<
  Record<string, { method: HttpMethod; evidence: Evidence }>
> = {
  Get: { method: "GET", evidence: "@nestjs/common decorators/http/request-mapping.decorator.d.ts" },
  Post: { method: "POST", evidence: "request-mapping.decorator.d.ts" },
  Put: { method: "PUT", evidence: "request-mapping.decorator.d.ts" },
  Patch: { method: "PATCH", evidence: "request-mapping.decorator.d.ts" },
  Delete: { method: "DELETE", evidence: "request-mapping.decorator.d.ts" },
  All: { method: "ALL", evidence: "request-mapping.decorator.d.ts" },
  Options: { method: "OPTIONS", evidence: "request-mapping.decorator.d.ts" },
  Head: { method: "HEAD", evidence: "request-mapping.decorator.d.ts" },
};

/**
 * A parameter decorator of `@nestjs/common`: where the value comes from, and the argument that
 * holds the key it reads (`"id"` in `@Param("id")`) when that argument is a string. The arguments
 * after the key, or all of them without one, are pipes.
 */
export const PARAM_DECORATORS: Readonly<
  Record<string, { source: Exclude<Source, "custom">; keyArgument: 0; evidence: Evidence }>
> = {
  Param: {
    source: "param",
    keyArgument: 0,
    evidence: "route-params.decorator.d.ts `Param(property, ...pipes)`",
  },
  Query: {
    source: "query",
    keyArgument: 0,
    evidence: "route-params.decorator.d.ts `Query(property, ...pipes)`",
  },
  Headers: {
    source: "headers",
    keyArgument: 0,
    evidence: "route-params.decorator.d.ts `Headers(property)`",
  },
  Body: {
    source: "body",
    keyArgument: 0,
    evidence:
      "route-params.decorator.d.ts `Body(property, ...pipes)`; https://docs.nestjs.com/controllers, Request object: `@Body(key?: string)` is `req.body` / `req.body[key]`",
  },
  UploadedFile: {
    source: "file",
    keyArgument: 0,
    evidence: "route-params.decorator.d.ts `UploadedFile(fileKey, ...pipes)`",
  },
  UploadedFiles: {
    source: "file",
    keyArgument: 0,
    evidence: "route-params.decorator.d.ts `UploadedFiles(...pipes)`",
  },
};

// ---- pipes ------------------------------------------------------------------------------------

/** A runtime type the compiler writes into the decorator metadata, as `MetadataType` names it. */
export type Metatype = string;

/**
 * A behaviour of Nest's own pipes that the NestJS documentation states: the page, its words, and
 * the versions whose documentation states it. The pages quoted are those of the docs.nestjs.com
 * repository at 68da2b2f (2026-11-26); `since` is the NestJS major that was current when the page
 * first said it, read from the same repository's history (the validation and file-upload pages
 * were under `/techniques/` until 2026-09). Nothing the pages leave unsaid is here: such a case is
 * "not checked".
 */
export type Documented = {
  readonly package: "@nestjs/common";
  /** What it decides, after "not checked: … : ": `whether Nest passes a route parameter as a string`. */
  readonly what: string;
  readonly range: string;
  readonly page: string;
  readonly says: string;
};

/** NestJS 7 to 12: the docs of each say it; a later major is not known until its docs are read. */
const SINCE_7 = ">=7.0.0 <13.0.0";

export const DOCUMENTED: Readonly<Record<DocumentedKey, Documented>> = {
  paramsAreStrings: {
    package: "@nestjs/common",
    what: "whether Nest passes it as a string",
    range: SINCE_7,
    page: "https://docs.nestjs.com/application/validation, Transform payload objects; since the NestJS 7 docs (2020-05)",
    says: "Path parameters and query parameters always arrive as strings.",
  },
  transformConverts: {
    package: "@nestjs/common",
    what: "what `transform` gives it",
    range: SINCE_7,
    page: "https://docs.nestjs.com/application/validation, Transform payload objects; since the NestJS 7 docs (2020-05)",
    says: "With auto-transformation enabled, `ValidationPipe` also converts primitive types. … Because the method signature declares `id` as a `number`, `ValidationPipe` converts the string identifier to a number. (What it gives for a string that is not a number is not stated.)",
  },
  validatesClasses: {
    package: "@nestjs/common",
    what: "whether `ValidationPipe` validates it",
    range: SINCE_7,
    page: "https://docs.nestjs.com/pipes, Class validator (`toValidate`: `[String, Boolean, Number, Array, Object]`, and `if (!metatype || !this.toValidate(metatype)) return value`); https://docs.nestjs.com/application/validation, Auto-validation and Parsing and validating arrays; since the NestJS 7 docs (2020-05)",
    says: "The helper method `toValidate()` skips validation when the argument being processed is a native JavaScript type. … TypeScript does not emit metadata for generics or interfaces, so `ValidationPipe` cannot validate DTOs declared with them. … `ValidationPipe` only validates parameters typed with a class.",
  },
  customNotValidated: {
    package: "@nestjs/common",
    what: "whether `ValidationPipe` validates a custom decorator's value",
    range: ">=8.0.0 <13.0.0",
    page: "https://docs.nestjs.com/custom-decorators, Working with pipes; since the NestJS 8 docs (2021-09)",
    says: "By default, `ValidationPipe` does not validate arguments annotated with custom decorators. That's why the example above sets the `validateCustomDecorators` option to `true`.",
  },
  defaultValue: {
    package: "@nestjs/common",
    what: "what `DefaultValuePipe` gives it",
    range: SINCE_7,
    page: "https://docs.nestjs.com/pipes, Providing defaults; since the NestJS 7 docs (2020-05)",
    says: "`Parse*` pipes expect a parameter's value to be defined and throw an exception when they receive `null` or `undefined` … To let an endpoint handle missing query string parameters, provide a default value that is applied before the `Parse*` pipes operate on it. The `DefaultValuePipe` serves this purpose.",
  },
  paramKey: {
    package: "@nestjs/common",
    what: "what `@Param` reads",
    range: SINCE_7,
    page: "https://docs.nestjs.com/controllers, Request object (the decorator table); since the NestJS 7 docs (2020-05)",
    says: "`@Param(key?: string)`: `req.params` / `req.params[key]`",
  },
  forbidsNonWhitelisted: {
    package: "@nestjs/common",
    what: "whether `forbidNonWhitelisted` rejects a request that sends it",
    range: SINCE_7,
    page: "https://docs.nestjs.com/application/validation, Stripping properties and the options table (`errorHttpStatusCode`: `BadRequestException` by default); since the NestJS 7 docs (2020-06)",
    says: "With this option enabled, properties without any decorator in the validation class are removed. Alternatively, you can reject requests that contain non-whitelisted properties with an error response. To do so, set `forbidNonWhitelisted` to `true` in addition to `whitelist`.",
  },
};

/** The metatypes `ValidationPipe` skips (`DOCUMENTED.validatesClasses`): the native types. */
export const VALIDATION_PIPE_SKIPS: ReadonlySet<Metatype> = new Set([
  "String",
  "Boolean",
  "Number",
  "Array",
  "Object",
  "undefined",
]);

/**
 * `DefaultValuePipe`: it gives its default for a missing value (`DOCUMENTED.defaultValue`). In the
 * docs' example (`new DefaultValuePipe(0), ParseIntPipe`) a value that is sent goes on to
 * `ParseIntPipe` to be parsed: it is still the string.
 */
export const DEFAULT_VALUE_PIPE: { readonly name: "DefaultValuePipe" } = {
  name: "DefaultValuePipe",
};

/**
 * The parse pipes of `@nestjs/common`, and what each gives the handler where a docs page states
 * it; null where none does (the pipe is listed, its result is not described), which is "not
 * checked". `range`: the NestJS versions whose docs state it, from the major that was current when
 * the page first named the pipe. Outside it, what the pipe gives is "not checked".
 */
/**
 * What a parse pipe gives, as a type the checker compares with the parameter's: one of
 * TypeScript's own types, or `array` for an array of any items; null when the docs state no type.
 */
export type ParseOutput = "number" | "boolean" | "string" | "array";

export const PARSE_PIPES: Readonly<
  Record<
    ParsePipeName,
    { gives: string | null; type: ParseOutput | null; range: string; evidence: Evidence }
  >
> = {
  ParseIntPipe: {
    gives: "number",
    type: "number",
    range: SINCE_7,
    evidence:
      "https://docs.nestjs.com/pipes, Built-in pipes: `ParseIntPipe` ensures that a route handler parameter is converted to a JavaScript integer, or throws an exception if the conversion fails; since the NestJS 7 docs (the page names it from 2019-02)",
  },
  ParseBoolPipe: {
    gives: "boolean",
    type: "boolean",
    range: SINCE_7,
    evidence:
      "https://docs.nestjs.com/application/validation, Explicit conversion: `@Query('sort', ParseBoolPipe) sort: boolean`, `typeof sort === 'boolean'`; since the NestJS 7 docs (2020-03)",
  },
  ParseArrayPipe: {
    gives: "array",
    type: "array",
    range: SINCE_7,
    evidence:
      "https://docs.nestjs.com/application/validation, Parsing and validating arrays: `@Query('ids', new ParseArrayPipe({ items: Number, separator: ',' })) ids: number[]`; since the NestJS 7 docs (2020-03)",
  },
  ParseUUIDPipe: {
    gives: "string",
    type: "string",
    range: SINCE_7,
    evidence:
      "https://docs.nestjs.com/pipes, Binding pipes: `ParseUUIDPipe` verifies that a string parameter is a UUID; since the NestJS 7 docs (the page names it from 2019-05)",
  },
  ParseFilePipe: {
    gives: "the uploaded file",
    type: null,
    range: ">=8.0.0 <13.0.0",
    evidence:
      "https://docs.nestjs.com/http/file-upload, File validation; since the docs of 2022-06 (NestJS 8)",
  },
  ParseFloatPipe: {
    gives: null,
    type: null,
    range: SINCE_7,
    evidence: "https://docs.nestjs.com/pipes lists it only; since the docs of 2021-03 (NestJS 7)",
  },
  ParseEnumPipe: {
    gives: null,
    type: null,
    range: SINCE_7,
    evidence: "https://docs.nestjs.com/pipes lists it only; since the docs of 2021-03 (NestJS 7)",
  },
  ParseDatePipe: {
    gives: null,
    type: null,
    range: ">=11.0.0 <13.0.0",
    evidence: "https://docs.nestjs.com/pipes lists it only; since the NestJS 11 docs (2024-12)",
  },
};

/**
 * A parse pipe with `optional: true` lets a missing value through: the handler gets `undefined`.
 * The NestJS 12 docs say it (the sentence is in the repository from 2026-09).
 */
export const PARSE_OPTIONAL: Stated<true> = {
  package: "@nestjs/common",
  what: "what a parse pipe with `optional: true` gives a missing value",
  range: ">=12.0.0 <13.0.0",
  page: 'https://docs.nestjs.com/pipes, Providing defaults: "By default, `Parse*` pipes expect a parameter\'s value to be defined and throw an exception when they receive `null` or `undefined` (unless you set their `optional` option to `true`)."; since the NestJS 12 docs (2026-09)',
  value: true,
};

/**
 * `StandardSchemaValidationPipe` (`@nestjs/common` 12) validates against the schema Nest passes
 * with the parameter; stateward does not read schemas, so what it gives is "not checked".
 */
export const SCHEMA_PIPE = {
  name: "StandardSchemaValidationPipe",
  evidence:
    "https://docs.nestjs.com/pipes, Built-in pipes and Schema based validation: it 'uses the `schema` field to validate arguments with any Standard Schema compatible library'; since the NestJS 12 docs (2026-06)",
} as const;

/**
 * The options `ValidationPipe` declares for itself (`ValidationPipeOptions` in
 * `pipes/validation.pipe.d.ts`); any other key is a class-validator option
 * (https://docs.nestjs.com/application/validation, Using the built-in ValidationPipe: "In addition
 * to these, all `class-validator` options (inherited from the `ValidatorOptions` interface) are
 * available").
 * What the handler receives when only such options are set, without `transform`, no docs page
 * states: that case is "not checked".
 */
export const VALIDATION_PIPE_OWN_OPTIONS: ReadonlySet<string> = new Set([
  "transform",
  "disableErrorMessages",
  "errorHttpStatusCode",
  "expectedType",
  "transformOptions",
  "exceptionFactory",
  "validatorPackage",
  "transformerPackage",
  "validateCustomDecorators",
  "errorFormat",
  "maxErrorMessagesLength",
  "forbidUnknownValues",
]);

// ---- behaviours that change by version ---------------------------------------------------------

/**
 * A behaviour that holds for the versions each range names. A version outside every range, or a
 * version stateward cannot read, gives "not checked": never the latest version's behaviour.
 */
export type Versioned<T> = {
  readonly package: string;
  /** What the behaviour decides, after "not checked: ": `whether an error's \`statusCode\` is sent`. */
  readonly what: string;
  readonly ranges: readonly {
    readonly range: string;
    readonly value: T;
    readonly evidence: Evidence;
  }[];
};

/**
 * The behaviour a file's project gets from `fact`, by the version of its package; or why not
 * known.
 */
export function versioned<T>(
  fact: Versioned<T>,
  file: string,
): { kind: "known"; value: T } | Unread {
  const read = packageVersionOf({ file }, fact.package);
  let unknown: Unread | undefined;
  for (const entry of fact.ranges) {
    const answer = versionSatisfies(read, entry.range);
    if (answer === true) return { kind: "known", value: entry.value };
    if (typeof answer === "object") unknown ??= answer;
  }
  if (unknown !== undefined) return unknown;
  const version = read.kind === "exact" ? read.version : read.kind === "range" ? read.range : "";
  return unread(`stateward has no evidence for \`${fact.package}@${version}\``, {
    hint: `check it by hand for this version of \`${fact.package}\``,
  });
}

/** Whether the docs of the NestJS version a file runs state `fact`; or why that is not known. */
export function documentedFor(
  fact: Documented,
  file: string,
): { kind: "known"; value: true } | Unread {
  return versioned(
    {
      package: fact.package,
      what: fact.what,
      ranges: [{ range: fact.range, value: true, evidence: fact.page }],
    },
    file,
  );
}

/**
 * A behaviour a documentation page states, for the versions of `package` whose documentation
 * states it: the page and its words. A version outside the range, or one stateward cannot read,
 * gives "not checked".
 */
export type Stated<T> = {
  readonly package: string;
  /** What it decides, after "not checked: ": `whether Nest calls lifecycle hooks on it`. */
  readonly what: string;
  readonly range: string;
  readonly page: string;
  readonly value: T;
};

/** The value a file's project gets from `fact`, by the version of its package; or why not known. */
export function statedFor<T>(fact: Stated<T>, file: string): { kind: "known"; value: T } | Unread {
  return versioned(
    {
      package: fact.package,
      what: fact.what,
      ranges: [{ range: fact.range, value: fact.value, evidence: fact.page }],
    },
    file,
  );
}

// ---- errors ------------------------------------------------------------------------------------

/**
 * What NestJS's default filter answers for an error that is not an `HttpException`
 * (https://docs.nestjs.com/exception-filters). Every version's page: an unrecognized exception
 * gives 500. From the NestJS 8 docs (2021-03) to the 11 docs, a hint adds: "any thrown exception
 * containing the `statusCode` and `message` properties will be properly populated and sent back
 * as a response". The NestJS 12 page (since 2026-09) narrows it: "A thrown error that carries
 * `statusCode` and `message` properties in the shape that library [`http-errors`] produces is
 * sent back with those values"; what that shape is, it does not say.
 */
export type ErrorStatusRule =
  /** Only an `HttpException` has a status (NestJS 7). */
  | "none"
  /** An error with a `statusCode` field has that status (8 to 11). */
  | "status-field"
  /** An error of `http-errors` has its status; any other with a `statusCode` field is not checked (12). */
  | "http-errors-shape";

export const ERROR_STATUS_FIELD: Versioned<ErrorStatusRule> = {
  package: "@nestjs/core",
  what: "whether NestJS sends an error's `statusCode` as the status",
  ranges: [
    {
      range: ">=7.0.0 <8.0.0",
      value: "none",
      evidence:
        "https://docs.nestjs.com/exception-filters, Exception filters: an unrecognized exception gets the default 500 response; the NestJS 7 docs have no `http-errors` hint",
    },
    {
      range: ">=8.0.0 <12.0.0",
      value: "status-field",
      evidence:
        "https://docs.nestjs.com/exception-filters, the `http-errors` hint, from the NestJS 8 docs (2021-03) to the 11 docs",
    },
    {
      range: ">=12.0.0 <13.0.0",
      value: "http-errors-shape",
      evidence:
        "https://docs.nestjs.com/exception-filters, the `http-errors` hint of the NestJS 12 docs",
    },
  ],
};

/** The package whose errors NestJS's default filter answers with their status (`HTTP_ERRORS`). */
export const HTTP_ERRORS_PACKAGE = "http-errors";

/**
 * Whether NestJS's default filter answers an error of `http-errors` with its status: the
 * `http-errors` hint of https://docs.nestjs.com/exception-filters ("the global exception filter
 * partially supports the `http-errors` library"), first in the docs of 2021-03.
 */
export const HTTP_ERRORS: Versioned<boolean> = {
  package: "@nestjs/core",
  what: "whether NestJS sends the status of an `http-errors` error",
  ranges: [
    {
      range: ">=7.0.0 <8.0.0",
      value: false,
      evidence:
        "https://docs.nestjs.com/exception-filters: the NestJS 7 docs have no `http-errors` hint; an unrecognized exception gets 500",
    },
    {
      range: ">=8.0.0 <13.0.0",
      value: true,
      evidence:
        "https://docs.nestjs.com/exception-filters, the `http-errors` hint; since the NestJS 8 docs (2021-03)",
    },
  ],
};

// ---- guards ------------------------------------------------------------------------------------

/**
 * `Reflector.createDecorator()`, which makes a decorator that is its own typed key, from 10.2.0:
 * a hint suggests it only for a project whose NestJS has it.
 */
export const CREATE_DECORATOR: Versioned<boolean> = {
  package: "@nestjs/core",
  what: "whether `Reflector.createDecorator` exists",
  ranges: [
    {
      range: ">=10.2.0",
      value: true,
      evidence:
        "services/reflector.service.d.ts declares `createDecorator` in 10.2.0, 10.4.1, 11.1.18, 12.5.1",
    },
    {
      range: "<10.2.0",
      value: false,
      evidence:
        "services/reflector.service.d.ts has no `createDecorator` in 7.0.5, 8.2.0, 9.4.0, 10.1.0, 10.1.3",
    },
  ],
};

// ---- mapped types ------------------------------------------------------------------------------

/** What a mapped type makes of the classes it is given. */
export type MappedKind = "partial" | "pick" | "omit" | "intersection";

/**
 * The mapped types of `@nestjs/mapped-types` and their copies in `@nestjs/swagger`: "Mapped types"
 * in https://docs.nestjs.com/application/validation (since 2021-02, the NestJS 7 docs) and
 * https://docs.nestjs.com/openapi/mapped-types (since 2020-04). `PartialType` "returns a type
 * (class) with all the properties of the input type set to optional"; `PickType` "constructs a
 * new type (class) by picking a set of properties from an input type"; `OmitType` picks "all
 * properties from an input type and then removing a particular set of keys"; `IntersectionType`
 * "combines two types into one new type (class)".
 */
export const MAPPED_TYPES: Readonly<Record<string, MappedKind>> = {
  PartialType: "partial",
  PickType: "pick",
  OmitType: "omit",
  IntersectionType: "intersection",
};

/** The packages whose mapped types the pages above describe. */
export const MAPPED_TYPE_PACKAGES: readonly string[] = ["@nestjs/mapped-types", "@nestjs/swagger"];

export const MAPPED_TYPES_STATED: Stated<true> = {
  package: "@nestjs/common",
  what: "what the mapped type gives",
  range: SINCE_7,
  page: "https://docs.nestjs.com/application/validation, Mapped types; since the NestJS 7 docs",
  value: true,
};

/**
 * `PartialType` of `@nestjs/mapped-types` skips validation of `null` as well as `undefined`, and
 * `{ skipNullProperties: false }` makes it skip only `undefined`. The page says so only since the
 * NestJS 12 docs (2026-11); before, it says only that the properties become optional, so whether
 * `null` is validated is "not checked". The `@nestjs/swagger` page says neither.
 */
export const PARTIAL_TYPE_NULL: Stated<true> = {
  package: "@nestjs/common",
  what: "whether `PartialType` lets `null` through",
  range: ">=12.0.0 <13.0.0",
  page: "https://docs.nestjs.com/application/validation, Mapped types: 'Like `@IsOptional()`, `PartialType()` skips validation for `null` as well as `undefined`. To validate `null` and skip only `undefined`, pass `{ skipNullProperties: false }` as the second argument'; since the NestJS 12 docs (2026-11)",
  value: true,
};

// ---- interceptors ------------------------------------------------------------------------------

/**
 * What an rxjs operator in an interceptor's `next.handle().pipe(…)` does, as
 * https://docs.nestjs.com/interceptors states it (`RXJS_OPERATORS_STATED`): `catchError()`
 * overrides thrown exceptions (Exception mapping). Any other operator is not read.
 */
export type RxjsEffect = "maps-errors";

export const RXJS_OPERATORS: Readonly<Record<string, RxjsEffect>> = {
  catchError: "maps-errors",
};

export const RXJS_OPERATORS_STATED: Stated<true> = {
  package: "@nestjs/common",
  what: "whether the interceptor maps errors",
  range: SINCE_7,
  page: "https://docs.nestjs.com/interceptors, Exception mapping: 'Let's take advantage of RxJS's `catchError()` operator to override thrown exceptions'; since the NestJS 7 docs",
  value: true,
};

// ---- the request -------------------------------------------------------------------------------

/** The members of the request the pack reads, and where the user's property is named. */
export const REQUEST = {
  /** `context.switchToHttp().getRequest()` of `@nestjs/common`'s `HttpArgumentsHost`. */
  getRequest: {
    package: "@nestjs/common",
    name: "getRequest",
    evidence: "interfaces/features/arguments-host.interface.d.ts",
  },
  /** Passport's guard writes the user to `request.user` (`REQUEST_USER_STATED`). */
  user: { default: "user" },
} as const;

/**
 * That Passport's guard writes what a strategy's `validate()` returns to `request.user`. The page
 * names the `property` option of `PassportModule.register()` but does not say what it does: a
 * project that sets it is not checked.
 */
export const REQUEST_USER_STATED: Stated<true> = {
  package: "@nestjs/common",
  what: "what the guard sets as the user",
  range: SINCE_7,
  page: "https://docs.nestjs.com/recipes/passport, Built-in Passport Guards: the guard 'assigns it to the `Request` object as `req.user`'; since the NestJS 6 docs (2019-06)",
  value: true,
};

/**
 * The name a Passport strategy registers under when `PassportStrategy(Strategy)` gives none, for
 * the strategy packages the docs name; a strategy of any other package has a name stateward does
 * not know.
 */
export const PASSPORT_DEFAULT_NAMES: Readonly<Record<string, string>> = {
  "passport-local": "local",
  "passport-jwt": "jwt",
};

export const PASSPORT_DEFAULT_NAMES_STATED: Stated<true> = {
  package: "@nestjs/common",
  what: "the name the strategy registers under",
  range: SINCE_7,
  page: "https://docs.nestjs.com/recipes/passport: 'Our Passport local strategy has a default name of `local`'; the passport-jwt guard 'is referenced by its default name, `jwt`'; since the NestJS 6 docs (2019-06)",
  value: true,
};

// ---- class-validator ---------------------------------------------------------------------------

/** What a class-validator decorator accepts, as its README describes it. */
export type ValidatorAccepts =
  | "string"
  | "number"
  | "integer"
  | "string-or-number"
  | "boolean"
  | "date"
  | "array"
  | "object"
  /** Every value but `null` and `undefined`. */
  | "defined"
  /** Every value but `""`, `null` and `undefined`. */
  | "not-empty"
  /** `""`, `null` and `undefined`. */
  | "empty"
  /** Every value, or every value but the few it names. */
  | "any"
  /** The values listed in its argument (`@IsIn`). */
  | "in"
  /** The value its argument is (`@Equals`). */
  | "equals"
  /** A valid value of the enum its argument is (`@IsEnum`). */
  | "enum"
  /** An instance of the class its argument names (`@IsInstance`). */
  | "instance"
  /** Skips the property's validators for `null` and `undefined` (`@IsOptional`). */
  | "optional"
  /** Skips the property's validators when its condition is false (`@ValidateIf`). */
  | "validate-if"
  /** Validates the nested object (`@ValidateNested`). */
  | "nested"
  /** Runs a constraint class (`@Validate`). */
  | "custom";

/**
 * The decorators of class-validator, each as the "Validation decorators" table of its README
 * describes it (and its sections Conditional validation, Validating nested objects and Custom
 * validation classes), with the versions whose README lists it: the README of each release tag
 * from 0.9.1 to 0.15.1 was read. Outside the range, what the decorator accepts is not checked.
 */
export const CLASS_VALIDATOR: Readonly<
  Record<string, { accepts: ValidatorAccepts; range: string; says: string }>
> = {
  Allow: {
    accepts: "any",
    range: ">=0.9.1 <0.16.0",
    says: "Prevent stripping off the property when no other constraint is specified for it.",
  },
  ArrayContains: {
    accepts: "array",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if array contains all values from the given array of values.",
  },
  ArrayMaxSize: {
    accepts: "array",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the array's length is less or equal to the specified number.",
  },
  ArrayMinSize: {
    accepts: "array",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the array's length is greater than or equal to the specified number.",
  },
  ArrayNotContains: {
    accepts: "array",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if array does not contain any of the given values.",
  },
  ArrayNotEmpty: {
    accepts: "array",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if given array is not empty.",
  },
  ArrayUnique: {
    accepts: "array",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if all array's values are unique.",
  },
  Contains: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string contains the seed.",
  },
  Equals: {
    accepts: "equals",
    range: ">=0.9.1 <0.16.0",
    says: 'Checks if value equals ("===") comparison.',
  },
  IsAlpha: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string contains only letters (a-zA-Z).",
  },
  IsAlphanumeric: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string contains only letters and numbers.",
  },
  IsArray: { accepts: "array", range: ">=0.9.1 <0.16.0", says: "Checks if the value is an array." },
  IsAscii: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string contains ASCII chars only.",
  },
  IsBIC: {
    accepts: "string",
    range: ">=0.12.0 <0.16.0",
    says: "Checks if a string is a BIC (Bank Identification Code) or SWIFT code.",
  },
  IsBase32: {
    accepts: "string",
    range: ">=0.12.0 <0.16.0",
    says: "Checks if a string is base32 encoded.",
  },
  IsBase58: {
    accepts: "string",
    range: ">=0.14.0 <0.16.0",
    says: "Checks if a string is base58 encoded.",
  },
  IsBase64: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if a string is base64 encoded.",
  },
  IsBoolean: {
    accepts: "boolean",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if a value is a boolean.",
  },
  IsBooleanString: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if a string is a boolean (e.g.",
  },
  IsBtcAddress: {
    accepts: "string",
    range: ">=0.12.0 <0.16.0",
    says: "Checks if the string is a valid BTC address.",
  },
  IsByteLength: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string's length (in bytes) falls in a range.",
  },
  IsCreditCard: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string is a credit card.",
  },
  IsCurrency: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string is a valid currency amount.",
  },
  IsDataURI: {
    accepts: "string",
    range: ">=0.12.0 <0.16.0",
    says: "Checks if the string is a data uri format.",
  },
  IsDate: { accepts: "date", range: ">=0.9.1 <0.16.0", says: "Checks if the value is a date." },
  IsDateString: { accepts: "string", range: ">=0.9.1 <0.16.0", says: "Alias for `@IsISO8601()`." },
  IsDecimal: {
    accepts: "string",
    range: ">=0.10.0 <0.16.0",
    says: "Checks if the string is a valid decimal value.",
  },
  IsDefined: {
    accepts: "defined",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if value is defined (!== undefined, !== null).",
  },
  IsDivisibleBy: {
    accepts: "number",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the value is a number that's divisible by another.",
  },
  IsEAN: {
    accepts: "string",
    range: ">=0.12.0 <0.16.0",
    says: "Checks if the string is an if the string is an EAN (European Article Number).",
  },
  IsEmail: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string is an email.",
  },
  IsEmpty: {
    accepts: "empty",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if given value is empty (=== '', === null, === undefined).",
  },
  IsEnum: {
    accepts: "enum",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the value is a valid enum.",
  },
  IsEthereumAddress: {
    accepts: "string",
    range: ">=0.12.0 <0.16.0",
    says: "Checks if the string is an Ethereum address using basic regex.",
  },
  IsFQDN: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string is a fully qualified domain name (e.g.",
  },
  IsFirebasePushId: {
    accepts: "string",
    range: ">=0.11.1 <0.16.0",
    says: "Checks if the string is a Firebase Push ID.",
  },
  IsFullWidth: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string contains any full-width chars.",
  },
  IsHSL: {
    accepts: "string",
    range: ">=0.14.0 <0.16.0",
    says: "Checks if the string is an HSL color based on CSS Colors Level 4 specification.",
  },
  IsHSLColor: {
    accepts: "string",
    range: ">=0.12.0 <0.14.0",
    says: "Checks if the string is an HSL color based on CSS Colors Level 4 specification.",
  },
  IsHalfWidth: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string contains any half-width chars.",
  },
  IsHash: { accepts: "string", range: ">=0.11.0 <0.16.0", says: "Checks if the string is a hash." },
  IsHexColor: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string is a hexadecimal color.",
  },
  IsHexadecimal: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string is a hexadecimal number.",
  },
  IsIBAN: {
    accepts: "string",
    range: ">=0.12.0 <0.16.0",
    says: "Checks if a string is a IBAN (International Bank Account Number).",
  },
  IsIP: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string is an IP (version 4 or 6).",
  },
  IsISBN: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string is an ISBN (version 10 or 13).",
  },
  IsISIN: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string is an ISIN (stock/security identifier).",
  },
  IsISO31661Alpha2: {
    accepts: "string",
    range: ">=0.10.0 <0.16.0",
    says: "Checks if the string is a valid ISO 3166-1 alpha-2 officially assigned country code.",
  },
  IsISO31661Alpha3: {
    accepts: "string",
    range: ">=0.10.0 <0.16.0",
    says: "Checks if the string is a valid ISO 3166-1 alpha-3 officially assigned country code.",
  },
  IsISO31661Numeric: {
    accepts: "string",
    range: ">=0.15.0 <0.16.0",
    says: "Checks if the string is a valid ISO 3166-1 numeric officially assigned country code.",
  },
  IsISO4217CurrencyCode: {
    accepts: "string",
    range: ">=0.14.0 <0.16.0",
    says: "Checks if the string is an ISO 4217 currency code.",
  },
  IsISO6391: {
    accepts: "string",
    range: ">=0.15.0 <0.16.0",
    says: "Checks if the string is a valid ISO 639-1 officially assigned language code.",
  },
  IsISO8601: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string is a valid ISO 8601 date format.",
  },
  IsISRC: { accepts: "string", range: ">=0.12.0 <0.16.0", says: "Checks if the string is a ISRC." },
  IsISSN: { accepts: "string", range: ">=0.11.0 <0.16.0", says: "Checks if the string is a ISSN." },
  IsIdentityCard: {
    accepts: "string",
    range: ">=0.12.0 <0.16.0",
    says: "Checks if the string is a valid identity card code.",
  },
  IsIn: {
    accepts: "in",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if value is in an array of allowed values.",
  },
  IsInstance: {
    accepts: "instance",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the property is an instance of the passed value.",
  },
  IsInt: {
    accepts: "integer",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the value is an integer number.",
  },
  IsJSON: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string is valid JSON.",
  },
  IsJWT: {
    accepts: "string",
    range: ">=0.11.0 <0.16.0",
    says: "Checks if the string is valid JWT.",
  },
  IsLatLong: {
    accepts: "string",
    range: ">=0.10.2 <0.16.0",
    says: "Checks if the string is a valid latitude-longitude coordinate in the format lat, long.",
  },
  IsLatitude: {
    accepts: "string-or-number",
    range: ">=0.10.2 <0.16.0",
    says: "Checks if the string or number is a valid latitude coordinate.",
  },
  IsLocale: {
    accepts: "string",
    range: ">=0.12.0 <0.16.0",
    says: "Checks if the string is a locale.",
  },
  IsLongitude: {
    accepts: "string-or-number",
    range: ">=0.10.2 <0.16.0",
    says: "Checks if the string or number is a valid longitude coordinate.",
  },
  IsLowercase: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string is lowercase.",
  },
  IsMACAddress: {
    accepts: "string",
    range: ">=0.11.0 <0.16.0",
    says: "Checks if the string is a MAC Address.",
  },
  IsMagnetURI: {
    accepts: "string",
    range: ">=0.12.0 <0.16.0",
    says: "Checks if the string is a magnet uri format.",
  },
  IsMilitaryTime: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string is a valid representation of military time in the format HH:MM.",
  },
  IsMimeType: {
    accepts: "string",
    range: ">=0.12.0 <0.16.0",
    says: "Checks if the string matches to a valid MIME type format.",
  },
  IsMobilePhone: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string is a mobile phone number.",
  },
  IsMongoId: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string is a valid hex-encoded representation of a MongoDB ObjectId.",
  },
  IsMultibyte: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string contains one or more multibyte chars.",
  },
  IsNegative: {
    accepts: "number",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the value is a negative number smaller than zero.",
  },
  IsNotEmpty: {
    accepts: "not-empty",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if given value is not empty (!== '', !== null, !== undefined).",
  },
  IsNotEmptyObject: {
    accepts: "object",
    range: ">=0.10.2 <0.16.0",
    says: "Checks if the object is not empty.",
  },
  IsNotIn: {
    accepts: "any",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if value is not in an array of disallowed values.",
  },
  IsNumber: {
    accepts: "number",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the value is a number.",
  },
  IsNumberString: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string is numeric.",
  },
  IsObject: {
    accepts: "object",
    range: ">=0.10.2 <0.16.0",
    says: "Checks if the object is valid Object (null, functions, arrays will return false).",
  },
  IsOctal: {
    accepts: "string",
    range: ">=0.12.0 <0.16.0",
    says: "Checks if the string is a octal number.",
  },
  IsOptional: {
    accepts: "optional",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if given value is empty (=== null, === undefined) and if so, ignores all the validators on the property.",
  },
  IsPassportNumber: {
    accepts: "string",
    range: ">=0.12.0 <0.16.0",
    says: "Checks if the string is a valid passport number relative to a specific country code.",
  },
  IsPhoneNumber: {
    accepts: "string",
    range: ">=0.10.0 <0.16.0",
    says: "Checks if the string is a valid phone number using libphonenumber-js.",
  },
  IsPort: {
    accepts: "string",
    range: ">=0.11.0 <0.16.0",
    says: "Checks if the string is a valid port number.",
  },
  IsPositive: {
    accepts: "number",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the value is a positive number greater than zero.",
  },
  IsPostalCode: {
    accepts: "string",
    range: ">=0.12.0 <0.16.0",
    says: "Checks if the string is a postal code.",
  },
  IsRFC3339: {
    accepts: "string",
    range: ">=0.12.0 <0.16.0",
    says: "Checks if the string is a valid RFC 3339 date.",
  },
  IsRgbColor: {
    accepts: "string",
    range: ">=0.12.0 <0.16.0",
    says: "Checks if the string is a rgb or rgba color.",
  },
  IsSemVer: {
    accepts: "string",
    range: ">=0.12.0 <0.16.0",
    says: "Checks if the string is a Semantic Versioning Specification (SemVer).",
  },
  IsString: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the value is a string.",
  },
  IsStrongPassword: {
    accepts: "string",
    range: ">=0.14.0 <0.16.0",
    says: "Checks if the string is a strong password.",
  },
  IsSurrogatePair: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string contains any surrogate pairs chars.",
  },
  IsTaxId: {
    accepts: "string",
    range: ">=0.14.0 <0.16.0",
    says: "Checks if the string is a valid tax ID. Default locale is `en-US`.",
  },
  IsTimeZone: {
    accepts: "string",
    range: ">=0.14.0 <0.16.0",
    says: "Checks if the string represents a valid IANA time-zone.",
  },
  IsUUID: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string is a UUID (version 1-8, nil, max, loose, all).",
  },
  IsUppercase: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string is uppercase.",
  },
  IsUrl: { accepts: "string", range: ">=0.9.1 <0.16.0", says: "Checks if the string is a URL." },
  IsVariableWidth: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string contains a mixture of full and half-width chars.",
  },
  Length: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string's length falls in a range.",
  },
  Matches: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if string matches the pattern.",
  },
  Max: {
    accepts: "number",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the given number is less than or equal to given number.",
  },
  MaxDate: {
    accepts: "date",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the value is a date that's before the specified date.",
  },
  MaxLength: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string's length is not more than given number.",
  },
  Min: {
    accepts: "number",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the given number is greater than or equal to given number.",
  },
  MinDate: {
    accepts: "date",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the value is a date that's after the specified date.",
  },
  MinLength: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string's length is not less than given number.",
  },
  NotContains: {
    accepts: "string",
    range: ">=0.9.1 <0.16.0",
    says: "Checks if the string not contains the seed.",
  },
  NotEquals: {
    accepts: "any",
    range: ">=0.9.1 <0.16.0",
    says: 'Checks if value not equal ("!==") comparison.',
  },
  Validate: {
    accepts: "custom",
    range: ">=0.9.1 <0.16.0",
    says: "Custom validation classes: a class implementing `ValidatorConstraintInterface`, used with `@Validate(Constraint)`.",
  },
  ValidateIf: {
    accepts: "validate-if",
    range: ">=0.9.1 <0.16.0",
    says: "The conditional validation decorator (`@ValidateIf`) can be used to ignore the validators on a property when the provided condition function returns false.",
  },
  ValidateNested: {
    accepts: "nested",
    range: ">=0.9.1 <0.16.0",
    says: "If your object contains nested objects and you want the validator to perform their validation too, then you need to use the `@ValidateNested()` decorator.",
  },
};

/** The kinds of value that are not a string: a decorator that accepts only them rejects one. */
export const REJECTS_STRING: ReadonlySet<ValidatorAccepts> = new Set([
  "number",
  "integer",
  "boolean",
]);

/**
 * class-validator's names for a validator the project writes: the decorator that takes a
 * constraint class (`@Validate(Constraint)`), the interface such a class implements, and the
 * functions that register a decorator with a constraint. A constraint's `validate` states what it
 * accepts only through a type predicate (`value is T`).
 */
export const CUSTOM_VALIDATION: {
  readonly decorator: string;
  readonly constraintInterface: string;
  readonly registers: ReadonlySet<string>;
  readonly evidence: Evidence;
} = {
  decorator: "Validate",
  constraintInterface: "ValidatorConstraintInterface",
  registers: new Set(["registerDecorator", "ValidateBy"]),
  evidence:
    "class-validator 0.14.4 Validate.d.ts, ValidatorConstraintInterface.d.ts, register-decorator.d.ts, ValidateBy.d.ts; README, Custom validation classes and Custom validation decorators",
};

/**
 * Packages whose decorators the NestJS docs describe for another purpose than validation:
 * `@ApiProperty()` makes a property visible to the `SwaggerModule`
 * (https://docs.nestjs.com/openapi/types-and-parameters), `@Field()` declares a GraphQL field,
 * `@nestjs/common`'s decorators declare routes, parameters and metadata, `@nestjs/mapped-types`
 * exports functions, and TypeORM's declare entities and columns
 * (https://docs.nestjs.com/data/typeorm). Validation is class-validator's
 * (https://docs.nestjs.com/application/validation).
 */
export const NOT_VALIDATING: {
  readonly packages: ReadonlySet<string>;
  readonly stated: Stated<true>;
} = {
  packages: new Set([
    "@nestjs/swagger",
    "@nestjs/mapped-types",
    "@nestjs/graphql",
    "@nestjs/common",
    "typeorm",
  ]),
  stated: {
    package: "@nestjs/common",
    what: "whether the decorator validates",
    range: SINCE_7,
    page: "https://docs.nestjs.com/openapi/types-and-parameters (since 2020-04), https://docs.nestjs.com/graphql/resolvers, https://docs.nestjs.com/techniques/database and https://docs.nestjs.com/application/validation; since the NestJS 7 docs",
    value: true,
  },
};

// ---- apps and lifecycle ------------------------------------------------------------------------

/**
 * The interceptors of `@nestjs/platform-express` that read a multipart body
 * (https://docs.nestjs.com/http/file-upload), each with the NestJS versions whose docs name it:
 * from the major that was current when the page first did. Outside the range, whether the route's
 * body is multipart is "not checked".
 */
export const FILE_INTERCEPTORS: Readonly<Record<string, { range: string; evidence: Evidence }>> = {
  FileInterceptor: {
    range: SINCE_7,
    evidence:
      "https://docs.nestjs.com/http/file-upload, Basic example; since the NestJS 7 docs (the page names it from 2019-02)",
  },
  FilesInterceptor: {
    range: SINCE_7,
    evidence:
      "https://docs.nestjs.com/http/file-upload, Array of files; since the NestJS 7 docs (the page names it from 2019-02)",
  },
  FileFieldsInterceptor: {
    range: SINCE_7,
    evidence:
      "https://docs.nestjs.com/http/file-upload, Multiple files; since the NestJS 7 docs (the page names it from 2019-02)",
  },
  AnyFilesInterceptor: {
    range: SINCE_7,
    evidence:
      "https://docs.nestjs.com/http/file-upload, Any files; since the NestJS 7 docs (the page names it from 2019-07)",
  },
  NoFilesInterceptor: {
    range: ">=9.0.0 <13.0.0",
    evidence:
      "https://docs.nestjs.com/http/file-upload, No files; since the docs of 2023-05 (NestJS 9)",
  },
};

/**
 * What a `NestFactory` method makes, by the type it returns (`nest-factory.d.ts` of
 * `@nestjs/core`): an `INestApplication` serves HTTP. An `INestApplicationContext` (a standalone
 * application, "without any network listeners", https://docs.nestjs.com/application-context) or
 * an `INestMicroservice` (https://docs.nestjs.com/microservices/basics) has no routes, but
 * lifecycle hooks all the same; both pages name their factory method since the docs of 2019-02.
 * Outside the range, whether such an app serves HTTP is "not checked".
 */
export const APP_TYPES: {
  readonly http: ReadonlySet<string>;
  readonly notHttp: ReadonlySet<string>;
  readonly notHttpStated: Stated<true>;
} = {
  http: new Set(["INestApplication"]),
  notHttp: new Set(["INestApplicationContext", "INestMicroservice"]),
  notHttpStated: {
    package: "@nestjs/common",
    what: "whether the app serves HTTP",
    range: SINCE_7,
    page: "https://docs.nestjs.com/application-context and https://docs.nestjs.com/microservices/basics; since the NestJS 7 docs",
    value: true,
  },
};

/**
 * The lifecycle hooks: the methods Nest calls by name on a provider that declares them
 * (https://docs.nestjs.com/fundamentals/lifecycle-events, the lifecycle events table; every hook
 * is in it since the docs of 2019-08). `range`: the versions whose docs list them, read through
 * `SINGLETON_ONLY.hook`; outside it, whether a hook makes a provider a singleton is "not checked".
 */
export const SINGLETON_HOOKS: { readonly names: readonly string[]; readonly range: string } = {
  names: [
    "onModuleInit",
    "onApplicationBootstrap",
    "onModuleDestroy",
    "beforeApplicationShutdown",
    "onApplicationShutdown",
  ],
  range: SINCE_7,
};

/**
 * The hooks Nest calls only when the app shuts down, in the order it calls them: "triggered only
 * when you call `app.close()` explicitly, or when the process receives a system signal … and you
 * have called `enableShutdownHooks()`" (https://docs.nestjs.com/fundamentals/lifecycle-events,
 * since the NestJS 7 docs).
 */
export const SHUTDOWN_HOOKS: readonly string[] = [
  "onModuleDestroy",
  "beforeApplicationShutdown",
  "onApplicationShutdown",
];

export const SHUTDOWN_HOOKS_STATED: Stated<true> = {
  package: "@nestjs/common",
  what: "whether Nest calls the shutdown hooks on a signal",
  range: SINCE_7,
  page: "https://docs.nestjs.com/fundamentals/lifecycle-events, Application shutdown: 'To use shutdown hooks, you must enable listeners by calling `enableShutdownHooks()`'; since the NestJS 7 docs",
  value: true,
};

/**
 * Why Nest needs a provider to stay a singleton, as the docs state it, with the versions whose
 * docs state it: `true` where it must stay one, `false` where the docs say request scope works.
 * A `@Processor` is not here: the queues page describes request-scoped consumers.
 */
export type SingletonReason = "hook" | "strategy" | "cron" | "gateway" | "declared-default";

export const SINGLETON_ONLY: Readonly<Record<SingletonReason, Versioned<boolean>>> = {
  hook: {
    package: "@nestjs/common",
    what: "whether Nest calls its lifecycle hooks",
    ranges: [
      {
        range: SINGLETON_HOOKS.range,
        value: true,
        evidence:
          "https://docs.nestjs.com/fundamentals/lifecycle-events: 'The lifecycle hooks listed above are not triggered for request-scoped classes'; since the NestJS 7 docs (2020-05)",
      },
    ],
  },
  strategy: {
    package: "@nestjs/common",
    what: "whether a Passport strategy may be request-scoped",
    ranges: [
      {
        range: ">=8.0.0 <13.0.0",
        value: true,
        evidence:
          "https://docs.nestjs.com/fundamentals/injection-scopes: 'Some providers must act as singletons and should not use request-scoped providers, like Passport strategies or Cron controllers'; since the NestJS 8 docs (2022-02)",
      },
    ],
  },
  cron: {
    package: "@nestjs/common",
    what: "whether a class with `@Cron` may be request-scoped",
    ranges: [
      {
        range: ">=8.0.0 <13.0.0",
        value: true,
        evidence:
          "https://docs.nestjs.com/fundamentals/injection-scopes, the notice on Passport strategies and Cron controllers; since the NestJS 8 docs (2022-02)",
      },
    ],
  },
  gateway: {
    package: "@nestjs/common",
    what: "whether a gateway may be request-scoped",
    ranges: [
      {
        range: ">=7.0.0 <12.0.0",
        value: true,
        evidence:
          "https://docs.nestjs.com/fundamentals/injection-scopes: 'Gateways should not use request-scoped providers because they must act as singletons', NestJS 7 to 11 docs",
      },
      {
        range: ">=12.0.0 <13.0.0",
        value: false,
        evidence:
          "https://docs.nestjs.com/fundamentals/injection-scopes: 'Starting with NestJS v12, WebSocket gateways support request-scoped providers'",
      },
    ],
  },
  "declared-default": {
    package: "@nestjs/common",
    what: "what `Scope.DEFAULT` declares",
    ranges: [
      {
        range: SINCE_7,
        value: true,
        evidence:
          "https://docs.nestjs.com/fundamentals/injection-scopes: 'If you do want to declare a provider as singleton scoped, use the `Scope.DEFAULT` value'; since the NestJS 7 docs",
      },
    ],
  },
};
