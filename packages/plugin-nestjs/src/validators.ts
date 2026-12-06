// The input rules on DTO classes, from the route model (received.ts): `@IsOptional()` and
// `null` (`nestjs/optional-allows-null`), conversions that lose the value (`nestjs/conversion-gives-wrong-value`),
// and pipes without `whitelist` (`nestjs/undeclared-fields-accepted`). Pure: the rules report from it, and
// `stateward routes` prints it.
import type { Location } from "@stateward/core";
import { acceptedOf, contains, listed, overlaps, typesText } from "./accepted.js";
import type { Accepted } from "./accepted.js";
import type { Atom, DtoClass, DtoField, Unread } from "./model.js";
import type { DtoUse, Model, Problem } from "./received.js";

export type InputRule =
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

/** How a DTO is read for one parameter: what decides which values pass. */
type Context = {
  use: DtoUse;
  /** A JSON body: `null` can arrive. */
  json: boolean;
  /** Every value arrives as a string: the query string, or multipart form data. */
  strings: boolean;
};

function keyOf(location: Location): string {
  return `${location.file}:${String(location.start)}`;
}

function contextOf(use: DtoUse): Context {
  return {
    use,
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

  unknown(unread: Unread, rule: InputRule): void {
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
export function inputFindings(model: Model): InputResult {
  const out = new Out();
  for (const use of usesOf(model)) {
    const context = contextOf(use);
    for (const dto of classesOf(use.dto)) {
      for (const field of dto.fields) conversionGivesWrongValue(field, context, out);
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
