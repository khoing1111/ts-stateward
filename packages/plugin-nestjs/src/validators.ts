// The input rules on DTO classes, from the route model (received.ts): what each property's
// validators accept against its declared type (`nestjs/validator-type-mismatch`), `@IsOptional()` and
// `null` (`nestjs/optional-allows-null`), conversions that lose the value (`nestjs/conversion-gives-wrong-value`),
// and pipes without `whitelist` (`nestjs/undeclared-fields-accepted`). Pure: the rules report from it, and
// `stateward routes` prints it.
import type { Location } from "@stateward/core";
import {
  acceptsSome,
  acceptedOf,
  contains,
  listed,
  overlaps,
  phrased,
  typesText,
  typeText,
} from "./accepted.js";
import type { Accepted } from "./accepted.js";
import type { Atom, Declared, DocumentedRead, DtoClass, DtoField, Unread } from "./model.js";
import type { DtoUse, Model, Problem } from "./received.js";

export type InputRule =
  | "nestjs/validator-type-mismatch"
  | "nestjs/optional-allows-null"
  | "nestjs/conversion-gives-wrong-value"
  | "nestjs/undeclared-fields-accepted";

export type InputFinding = {
  rule: InputRule;
  problem: Problem;
  /** A union member no value of passes: a weaker signal than a validator that is too broad. */
  info: boolean;
  /** The DTO properties the finding is about, for `stateward routes`. */
  fields: Location[];
};

export type InputResult = {
  findings: InputFinding[];
  /** The places a rule could not read, with the rule that reports each. */
  unknowns: { rule: InputRule; unread: Unread }[];
};

/** A property as `stateward routes` shows it under its parameter. */
export type PropertyView = {
  name: string;
  declared: string;
  accepts: string;
  rules: InputRule[];
};

/** The rules' options that change what is reported. */
export type InputOptions = {
  /** `nestjs/validator-type-mismatch`'s `closedSets`: a fixed set of values typed wider. */
  closedSets: boolean;
};

/** How a DTO is read for one parameter: what decides which values pass. */
type Context = {
  use: DtoUse;
  options: InputOptions;
  /** A JSON body: `null` can arrive. */
  json: boolean;
  /** Every value arrives as a string: the query string, or multipart form data. */
  strings: boolean;
};

function keyOf(location: Location): string {
  return `${location.file}:${String(location.start)}`;
}

function contextOf(use: DtoUse, options: InputOptions): Context {
  return {
    use,
    options,
    json: use.source === "body" && !use.multipart,
    strings: use.source === "query" || use.multipart,
  };
}

/** Every class a use reads: the DTO and, depth first, the classes of its nested properties. */
function classesOf(dto: DtoClass, seen = new Set<string>()): DtoClass[] {
  const key = keyOf(dto.location);
  if (seen.has(key)) return [];
  seen.add(key);
  return [
    dto,
    ...dto.fields.flatMap((field) => (field.nested === null ? [] : classesOf(field.nested, seen))),
  ];
}

const NULL: Atom = { kind: "null" };

function withoutNullish(atoms: readonly Atom[]): Atom[] {
  return atoms.filter((atom) => atom.kind !== "null" && atom.kind !== "undefined");
}

/** A validator that admits exactly the declared type, as a fix names it; undefined when none fits. */
function exampleFor(declared: Declared): string | undefined {
  if (declared.enum !== null) return `\`@IsEnum(${declared.enum.name})\``;
  const atoms = withoutNullish(declared.atoms);
  if (atoms.length > 0 && atoms.every((atom) => atom.kind === "literal")) {
    return `\`@IsIn([${atoms.map(typeText).join(", ")}])\``;
  }
  if (atoms.length !== 1) return undefined;
  const [only] = atoms;
  if (only === undefined) return undefined;
  switch (only.kind) {
    case "string":
      return "`@IsString()`";
    case "number":
      return "`@IsNumber()`";
    case "boolean":
      return "`@IsBoolean()`";
    case "date":
      return "`@IsDate()` with `@Type(() => Date)`";
    case "class":
      // Without `@IsObject()`, `@ValidateNested()` also passes `undefined` and arrays (probe P2).
      return `\`@ValidateNested()\`, \`@Type(() => ${only.name})\` and \`@IsObject()\``;
    case "object":
      return "`@IsObject()`";
    case "array": {
      // `each: true` also validates a single value that is not an array (probe slice2d.ts).
      const [item] = only.items;
      if (only.items.length === 1 && item?.kind === "class") {
        return `\`@IsArray()\`, \`@ValidateNested({ each: true })\` and \`@Type(() => ${item.name})\``;
      }
      const each =
        only.items.length === 1 && item !== undefined
          ? exampleFor({ text: "", atoms: [item], enum: null, shapes: null, record: null })
          : undefined;
      return each !== undefined && each.endsWith("()`") && !each.includes(" with ")
        ? `\`@IsArray()\` with ${each.slice(0, -3)}({ each: true })\``
        : "`@IsArray()`";
    }
    case "any":
    case "literal":
    case "null":
    case "undefined":
      return undefined;
    default: {
      const unreachable: never = only;
      return unreachable;
    }
  }
}

function addValidatorFix(declared: Declared): string {
  const example = exampleFor(declared);
  return example === undefined
    ? `add a validator for \`${declared.text}\``
    : `add a validator for \`${declared.text}\`, for example ${example}`;
}

/** The fix for validators that accept more than the type. */
function narrowFix(
  field: DtoField,
  accepted: Extract<Accepted, { kind: "set" }>,
  excess: readonly Atom[],
): string {
  const { declared } = field;
  const atoms = withoutNullish(declared.atoms);
  const enumNames =
    accepted.names.length > 0 && excess.every((atom) => overlaps(accepted.names, atom));
  if (declared.enum !== null) {
    return enumNames
      ? `use \`@IsIn([${declared.enum.members.map((member) => `${declared.enum?.name ?? ""}.${member}`).join(", ")}])\``
      : `use \`@IsEnum(${declared.enum.name})\``;
  }
  if (atoms.length > 0 && atoms.every((atom) => atom.kind === "literal")) {
    return `use \`@IsIn([${atoms.map(typeText).join(", ")}])\``;
  }
  const onlyNullish = excess.every((atom) => atom.kind === "null" || atom.kind === "undefined");
  const [onlyType] = atoms;
  if (
    atoms.length === 1 &&
    onlyType?.kind === "array" &&
    !excess.some((atom) => atom.kind === "array")
  ) {
    return "add `@IsArray()`";
  }
  if (
    accepted.nested &&
    excess.some((atom) => atom.kind === "array" || atom.kind === "undefined")
  ) {
    return atoms.some((atom) => atom.kind === "array") ? "add `@IsArray()`" : "add `@IsObject()`";
  }
  if (onlyNullish && accepted.optional?.mapped === null) {
    return `remove \`${accepted.optional.written}\`, or declare \`${field.name}\` optional`;
  }
  const example = exampleFor(declared);
  return example === undefined
    ? `use validators that accept only \`${declared.text}\``
    : `use ${example}`;
}

/** "\"draft\" or \"paid\"". */
function eitherOf(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} or ${items[items.length - 1] ?? ""}`;
}

/** The argument of a decorator as written: `Status` of `@IsEnum(Status)`; undefined when not one name. */
function namedArgument(written: string, decorator: string): string | undefined {
  return new RegExp(`^@${decorator}\\(([A-Za-z_$][\\w$.]*)\\)$`).exec(written)?.[1];
}

/**
 * With `closedSets`: validators that accept a fixed set of values (`@IsIn`, `@IsEnum`) on a
 * property typed wider (`string`, `number`), so the type does not say which values it holds.
 */
function closedSet(
  field: DtoField,
  accepted: Extract<Accepted, { kind: "set" }>,
): { message: string; hint: string } | undefined {
  const values = withoutNullish(accepted.checked);
  if (values.length === 0 || !values.every((atom) => atom.kind === "literal")) return undefined;
  const wide = withoutNullish(field.declared.atoms).some(
    (atom) => atom.kind === "string" || atom.kind === "number",
  );
  if (!wide) return undefined;
  const labels = values.map(typeText);
  const union = labels.join(" | ");
  const written = field.validators.flatMap((validator) =>
    validator.kind === "set" ? [validator.written] : [],
  );
  const enumName = written
    .map((text) => namedArgument(text, "IsEnum"))
    .find((name) => name !== undefined);
  const listName = written
    .map((text) => namedArgument(text, "IsIn"))
    .find((name) => name !== undefined);
  const hint =
    enumName !== undefined
      ? `type it \`${enumName}\``
      : listName !== undefined
        ? `type it \`(typeof ${listName})[number]\`, with \`${listName}\` declared \`as const\``
        : `type it \`${union}\``;
  return {
    message: `\`${field.name}\` accepts only ${eitherOf(labels.map((label) => `\`${label}\``))}, but its type is \`${withoutNullishText(field.declared.text)}\``,
    hint,
  };
}

/** `nestjs/validator-type-mismatch` for one property. */
function tooBroad(field: DtoField, accepted: Accepted, context: Context, out: Out): void {
  const { declared } = field;
  const report = (message: string, hint: string, info = false): void => {
    out.add({
      rule: "nestjs/validator-type-mismatch",
      problem: { message, hint, location: field.location, related: [] },
      info,
      fields: [field.location],
    });
  };
  // A constraint validates the whole value as its `validate` states: the cases below read it.
  const constrained = field.validators.some(
    (validator) =>
      validator.kind === "untyped-constraint" ||
      (validator.kind === "set" && validator.constraint !== null),
  );
  if (
    declared.record !== null &&
    validatesAsObject(field) &&
    !constrained &&
    !objectOfUnknowns(field, declared.record)
  ) {
    report(
      `\`${field.name}\` is a \`${declared.record.text}\`, which class-validator does not validate per value`,
      "validate it with a schema such as `z.record(z.string(), ActionSchema)`, or a custom validator",
    );
    return;
  }
  if (
    declared.shapes !== null &&
    accepted.kind === "set" &&
    outsideShapes(accepted, declared.shapes)
  ) {
    report(
      `\`${field.name}\` accepts values that match ${neitherOf(declared.shapes)}`,
      'validate it with a discriminator: `@Type(() => Base, { discriminator: { property: "kind", subTypes: [...] } })`, or a schema',
    );
    return;
  }
  switch (accepted.kind) {
    case "unread":
      for (const validator of accepted.validators) {
        out.unknown({
          message: validator.message,
          hint: validator.hint,
          location: validator.location,
        });
      }
      return;
    case "untyped-constraint":
      out.unknown({
        message: `not checked: whether \`${field.name}\` is validated as \`${declared.text}\`: the \`validate\` of ${accepted.constraint} states no type`,
        hint: `declare it as \`validate(value: unknown): value is ${withoutNullishText(declared.text)}\``,
        location: accepted.location,
      });
      return;
    case "none":
      if (declared.atoms.some((atom) => atom.kind === "any")) return;
      if (context.use.validation.whitelist) {
        if (declared.atoms.some((atom) => atom.kind === "undefined")) return;
        if (context.use.validation.forbidNonWhitelisted) {
          forbidden(field, context.use.forbidsStated, report, out);
          return;
        }
        report(
          `\`${field.name}\` has no validator, so \`whitelist\` removes it and it is always \`undefined\``,
          addValidatorFix(declared),
        );
        return;
      }
      report(
        `\`${field.name}\` has no validator, so it accepts any value`,
        addValidatorFix(declared),
      );
      return;
    case "nested-without-type":
      report(
        `\`${field.name}\` is not validated as \`${accepted.className}\`: \`${accepted.written}\` needs \`@Type(() => ${accepted.className})\``,
        `add \`@Type(() => ${accepted.className})\` and ${declared.atoms.some((atom) => atom.kind === "array") ? "`@IsArray()`" : "`@IsObject()`"}`,
      );
      return;
    case "set": {
      // `null` from `@IsOptional()` is `nestjs/optional-allows-null`'s; it never arrives outside JSON.
      const nullSkipped =
        accepted.optional?.skips === "nullish" && !overlaps(accepted.checked, NULL);
      const excess = accepted.atoms.filter(
        (atom) =>
          !contains(declared.atoms, atom) &&
          !(atom.kind === "null" && (nullSkipped || !context.json)),
      );
      // `transform` with `@Type(() => Date)` converts the value; what it gives for one that is
      // not a date is not stated, so the gap is the missing `@IsDate()`, not the value.
      if (excess.length > 0 && convertsToDate(field, context)) {
        report(
          `\`${field.name}\` has no \`@IsDate()\`, so an invalid date passes validation`,
          "add `@IsDate()`",
        );
        return;
      }
      if (excess.length > 0) {
        report(
          `\`${field.name}\` accepts ${phrased(excess)}, but its type is \`${declared.text}\``,
          narrowFix(field, accepted, excess),
        );
        return;
      }
      if (declared.atoms.some((atom) => atom.kind === "any")) return;
      if (context.options.closedSets) {
        const closed = closedSet(field, accepted);
        if (closed !== undefined) {
          report(closed.message, closed.hint);
          return;
        }
      }
      for (const member of declared.atoms) {
        if (acceptsSome(accepted, member)) continue;
        if (member.kind === "null" && !context.json) continue;
        report(
          `\`${field.name}\` can never be \`${typeText(member)}\`: its validators reject it`,
          `remove \`${typeText(member)}\` from its type, or change its validators`,
          true,
        );
      }
      return;
    }
    default: {
      const unreachable: never = accepted;
      return unreachable;
    }
  }
}

/** A `Date` property that `transform` converts with `@Type(() => Date)` and no validator checks as a date. */
/**
 * A required property with no validator under `whitelist` and `forbidNonWhitelisted`: a request
 * that sends it is rejected with 400, as the NestJS docs of the project's version state.
 */
function forbidden(
  field: DtoField,
  stated: DocumentedRead,
  report: (message: string, hint: string) => void,
  out: Out,
): void {
  if (stated.kind === "unread") {
    out.unknown({
      message: `not checked: whether \`forbidNonWhitelisted\` rejects a request that sends \`${field.name}\`: ${stated.reason}`,
      hint: stated.hint,
      location: field.location,
    });
    return;
  }
  report(
    `\`${field.name}\` has no validator, so \`forbidNonWhitelisted\` rejects every request that sends it with 400`,
    addValidatorFix(field.declared),
  );
}

function convertsToDate(field: DtoField, context: Context): boolean {
  const atoms = withoutNullish(field.declared.atoms);
  return (
    context.use.validation.transform &&
    atoms.length > 0 &&
    atoms.every((atom) => atom.kind === "date") &&
    field.conversions.some(
      (conversion) => conversion.kind === "type" && conversion.platform === "Date",
    )
  );
}

/** `@IsObject()` or `@ValidateNested()` on the property: what a `Record` is usually validated with. */
function validatesAsObject(field: DtoField): boolean {
  return field.validators.some(
    (validator) =>
      validator.kind === "nested" ||
      (validator.kind === "set" && validator.atoms.some((atom) => atom.kind === "object")),
  );
}

/**
 * A record whose values are `unknown` or `any`, validated with `@IsObject()` and no
 * `@ValidateNested()`: there is nothing to validate per value, and `@IsObject()` checks the object.
 */
function objectOfUnknowns(
  field: DtoField,
  record: NonNullable<DtoField["declared"]["record"]>,
): boolean {
  return (
    record.unknownValues &&
    field.validators.every((validator) => validator.kind !== "nested") &&
    field.validators.some(
      (validator) =>
        validator.kind === "set" && validator.atoms.some((atom) => atom.kind === "object"),
    )
  );
}

/** Whether the validators accept a value that is none of the union's shapes. */
function outsideShapes(
  accepted: Extract<Accepted, { kind: "set" }>,
  shapes: readonly string[],
): boolean {
  return withoutNullish(accepted.atoms).some(
    (atom) =>
      !(atom.kind === "class" && shapes.includes(atom.name)) &&
      !(atom.kind === "array" && accepted.nested),
  );
}

/** "neither `A` nor `B`", "none of `A`, `B` and `C`". */
function neitherOf(shapes: readonly string[]): string {
  const names = shapes.map((shape) => `\`${shape}\``);
  return names.length === 2
    ? `neither ${names[0] ?? ""} nor ${names[1] ?? ""}`
    : `none of ${listed(names)}`;
}

/** The `null` `@IsOptional()` lets through, for a property whose type excludes it. */
function letsNullThrough(field: DtoField, accepted: Accepted): boolean {
  return (
    accepted.kind === "set" &&
    accepted.optional?.skips === "nullish" &&
    !overlaps(accepted.checked, NULL) &&
    !contains(field.declared.atoms, NULL)
  );
}

/** `nestjs/optional-allows-null` for one class read from a JSON body. */
function allowsNull(dto: DtoClass, context: Context, out: Out): void {
  if (!context.json) return;
  const fields = dto.fields.filter((field) =>
    letsNullThrough(field, acceptedOf(field, { implicit: context.use.validation.implicitAny })),
  );
  if (fields.length === 0) return;
  const names = listed(fields.map((field) => `\`${field.name}\``));
  const options = fields.map(
    (field) =>
      field.validators.flatMap((validator) =>
        validator.kind === "optional" && validator.mapped !== null
          ? [validator.mapped.skipNullOption]
          : [],
      )[0],
  );
  const mapped = options.every((one) => one !== undefined);
  const types = fields.length === 1 ? "its type" : "their types";
  const hint = !mapped
    ? `add \`null\` to ${types}, or use a decorator that skips only \`undefined\`: \`@ValidateIf((_, value) => value !== undefined)\``
    : `add \`null\` to ${types}, or pass \`{ skipNullProperties: false }\` to \`PartialType\``;
  out.add({
    rule: "nestjs/optional-allows-null",
    problem: {
      message:
        fields.length === 1
          ? `\`@IsOptional()\` allows \`null\` for ${names}, whose type does not include \`null\``
          : `\`@IsOptional()\` allows \`null\` for ${names}, whose types do not include \`null\``,
      hint,
      location: dto.location,
      related: fields.map((field) => ({
        location: field.location,
        message: `\`${field.name}\` is declared \`${field.declared.text}\``,
      })),
    },
    info: false,
    fields: fields.map((field) => field.location),
  });
}

/** The fix for `"false"`: implicit conversion runs before `@Transform`, so it must read `obj[key]`. */
const RAW_BOOLEAN_FIX =
  'convert it from the raw value: `@Transform(({ obj, key }) => obj[key] === "true" ? true : obj[key] === "false" ? false : obj[key])`';
const BOOLEAN_FIX =
  'convert it explicitly: `@Transform(({ value }) => value === "true" ? true : value === "false" ? false : value)`';
const NUMBER_FIX =
  'convert it from the raw value: `@Transform(({ obj, key }) => obj[key] === "" ? undefined : Number(obj[key]))` with `@IsInt()`, or use a parse pipe';

/** `nestjs/conversion-gives-wrong-value` for one property. */
function conversionGivesWrongValue(field: DtoField, context: Context, out: Out): void {
  const { validation } = context.use;
  if (validation.handlerGets === "raw") return;
  const toBoolean = field.conversions.some(
    (conversion) => conversion.kind === "type" && conversion.platform === "Boolean",
  );
  const explicit = field.conversions.some(
    (conversion) => conversion.kind === "type" || conversion.readsRaw,
  );
  const report = (message: string, hint: string): void => {
    if (validation.handlerGets === "not-stated") {
      out.unknown(
        {
          message: `not checked: whether \`${field.name}\` is converted: the NestJS docs do not say what \`ValidationPipe\` gives without \`transform\``,
          hint: "set `transform: true` on the `ValidationPipe`, or check by hand",
          location: field.location,
        },
        "nestjs/conversion-gives-wrong-value",
      );
      return;
    }
    out.add({
      rule: "nestjs/conversion-gives-wrong-value",
      problem: { message, hint, location: field.location, related: [] },
      info: false,
      fields: [field.location],
    });
  };
  // A `@Transform` that reads the raw value (`obj[key]`): what the property ends with depends on
  // the order of the two conversions, which the class-transformer README does not state.
  const raw = field.conversions.some(
    (conversion) => conversion.kind === "transform" && conversion.readsRaw,
  );
  if (field.type === "Boolean" && toBoolean && raw) {
    const order = field.transformAfterType;
    if (order?.kind === "unread") {
      out.unknown(
        {
          message: `not checked: whether \`"false"\` becomes \`true\` for \`${field.name}\`: ${order.reason}`,
          hint: order.hint,
          location: field.location,
        },
        "nestjs/conversion-gives-wrong-value",
      );
      return;
    }
  }
  if (field.type === "Boolean" && (toBoolean || (validation.implicitAny && !explicit))) {
    report(
      `\`"false"\` becomes \`true\` for \`${field.name}\`: the conversion uses \`Boolean("false")\``,
      validation.implicitAny ? RAW_BOOLEAN_FIX : BOOLEAN_FIX,
    );
    return;
  }
  if (field.type === "Number" && context.strings && validation.implicitAny && !explicit) {
    report(
      `\`""\` becomes \`0\` for \`${field.name}\`: the conversion uses \`Number("")\``,
      NUMBER_FIX,
    );
  }
}

/** Findings, each once (a DTO read by several routes gives the same finding for each). */
class Out {
  readonly findings: InputFinding[] = [];
  readonly unknowns: { rule: InputRule; unread: Unread }[] = [];
  private readonly seen = new Set<string>();

  add(finding: InputFinding): void {
    const key = `${finding.rule}|${keyOf(finding.problem.location)}|${finding.problem.message}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.findings.push(finding);
  }

  unknown(unread: Unread, rule: InputRule = "nestjs/validator-type-mismatch"): void {
    const key = `unknown|${rule}|${keyOf(unread.location)}|${unread.message}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.unknowns.push({ rule, unread });
  }
}

function plural(count: number, one: string, many = `${one}s`): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

/** `nestjs/undeclared-fields-accepted`: each `ValidationPipe` without `whitelist`, with the DTO routes it runs for. */
function undeclaredFieldsAccepted(model: Model, out: Out): void {
  const byPipe = new Map<string, { location: Location; routes: Set<string> }>();
  for (const view of model.routes) {
    for (const param of view.params) {
      const { use } = param;
      if (use === null || !use.validation.runs || use.validation.whitelist) continue;
      for (const pipe of use.pipes) {
        const key = keyOf(pipe.location);
        const entry = byPipe.get(key) ?? { location: pipe.location, routes: new Set<string>() };
        entry.routes.add(keyOf(view.route.location));
        byPipe.set(key, entry);
      }
    }
  }
  for (const { location, routes } of byPipe.values()) {
    out.add({
      rule: "nestjs/undeclared-fields-accepted",
      problem: {
        message:
          routes.size === 1
            ? "`ValidationPipe` has no `whitelist`, so 1 route accepts fields its DTO does not declare"
            : `\`ValidationPipe\` has no \`whitelist\`, so ${plural(routes.size, "route")} accept fields their DTOs do not declare`,
        hint: "add `whitelist: true`; add `forbidNonWhitelisted: true` to reject such requests",
        location,
        related: [],
      },
      info: false,
      fields: [],
    });
  }
}

/** The DTO uses a `ValidationPipe` reads, in route order. */
function usesOf(model: Model): DtoUse[] {
  return model.routes.flatMap((view) =>
    view.params.flatMap((param) => (param.use?.validation.runs === true ? [param.use] : [])),
  );
}

/** Every finding of the input rules on DTO classes, from the route model. */
export function inputFindings(
  model: Model,
  options: InputOptions = { closedSets: false },
): InputResult {
  const out = new Out();
  for (const use of usesOf(model)) {
    const context = contextOf(use, options);
    for (const dto of classesOf(use.dto)) {
      for (const unread of dto.unread) out.unknown(unread);
      for (const field of dto.fields) {
        const accepted = acceptedOf(field, { implicit: use.validation.implicitAny });
        tooBroad(field, accepted, context, out);
        conversionGivesWrongValue(field, context, out);
      }
      allowsNull(dto, context, out);
    }
  }
  undeclaredFieldsAccepted(model, out);
  return { findings: out.findings, unknowns: out.unknowns };
}

/** A property's accepted values, short, for `stateward routes`. */
function acceptsText(accepted: Accepted, use: DtoUse): string {
  switch (accepted.kind) {
    case "unread":
    case "untyped-constraint":
      return "not checked";
    case "none":
      return use.validation.forbidNonWhitelisted
        ? "nothing: no validator, a request that sends it is rejected with 400"
        : use.validation.whitelist
          ? "nothing: no validator, removed by whitelist"
          : "any value: no validator";
    case "nested-without-type":
      return "not validated: no @Type";
    case "set":
      return typesText(accepted.atoms);
    default: {
      const unreachable: never = accepted;
      return unreachable;
    }
  }
}

/** The conversions before the validators, for `stateward routes`: ", after @Type(() => Number)". */
function conversionsText(field: DtoField): string {
  const texts = field.conversions.map((conversion) =>
    conversion.kind === "type"
      ? `@Type(() => ${conversion.to})`
      : `@Transform to ${conversion.returns ?? "any"}`,
  );
  return texts.length === 0 ? "" : `, after ${texts.join(" and ")}`;
}

/** The properties of a parameter's DTO, with what each accepts and the rules that report it. */
export function propertiesOf(use: DtoUse, result: InputResult): PropertyView[] {
  return use.dto.fields.map((field) => {
    const key = keyOf(field.location);
    const rules = result.findings
      .filter((finding) => finding.fields.some((location) => keyOf(location) === key))
      .map((finding) => finding.rule);
    return {
      name: field.name,
      declared: field.declared.text,
      accepts: `${acceptsText(acceptedOf(field, { implicit: use.validation.implicitAny }), use)}${conversionsText(field)}`,
      rules: [...new Set(rules)],
    };
  });
}

/** A declared type without its `| undefined` and `| null` members, as written: `string | null` is `string`. */
function withoutNullishText(text: string): string {
  const members = text.split("|").map((member) => member.trim());
  const kept = members.filter((member) => member !== "undefined" && member !== "null");
  return kept.length === 0 || kept.length === members.length ? text : kept.join(" | ");
}
