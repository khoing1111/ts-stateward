// What each handler parameter receives, from the route model of every file (model.ts): the app's
// pipeline, then each parameter's source, pipes and metadata type. Pure: the rule reports from it,
// and `stateward routes` prints it.
import type { FactNeed, Location, UnnamedFact } from "@stateward/core";
import { PARSE_PIPES } from "./facts.js";
import type { ParseOutput } from "./facts.js";
import type {
  AppModel,
  ClassKey,
  ControllerModel,
  DocumentedRead,
  DtoClass,
  DtoField,
  FileModel,
  ParamModel,
  PipeOptions,
  PipeRead,
  RouteModel,
  RouterRoute,
  Unread,
} from "./model.js";

export const RULE_ID = "nestjs/input-type-mismatch";

/** A problem the rule reports at a parameter. */
export type Problem = {
  message: string;
  hint: string;
  location: Location;
  related: { location: Location; message: string }[];
  /** A finding the rule judges a weaker signal than its own severity: an info. */
  severity?: "info";
  /** The declarations of the guarantees it stands against (`ProjectContext.report`). */
  against?: Location[];
  /** Against a guarantee the code states: an error while the rule is on. */
  stated?: true;
};

/** A place a rule cannot decide, with the guarantees whose proof stops there. */
export type Unknown = {
  message: string;
  hint: string;
  location: Location;
  against?: Location[];
  /** The `facts` lines that would decide it (`Finding.needs`). */
  needs?: readonly FactNeed[];
  /** The package calls that decide it and that no `facts` key can name (`Finding.unnamed`). */
  unnamed?: readonly UnnamedFact[];
};

/** A DTO class a `ValidationPipe` reads for a parameter: what the validator rules check. */
export type DtoUse = {
  dto: DtoClass;
  source: "body" | "query";
  /** The body is multipart form data: every field arrives as a string. */
  multipart: boolean;
  validation: Validation;
  /** The `ValidationPipe`s that run for the parameter, global first. */
  pipes: Extract<PipeRead, { kind: "validation" }>[];
  /** Whether the docs of the project's NestJS version state what `forbidNonWhitelisted` does. */
  forbidsStated: DocumentedRead;
};

/** What a parameter receives, in words for `stateward routes`. */
export type ParamView = {
  param: ParamModel;
  receives: string;
  problems: Problem[];
  unknowns: Unread[];
  /** The DTO class read for the parameter, when the pipeline is read; null otherwise. */
  use: DtoUse | null;
};

export type RouteView = {
  controller: ControllerModel;
  route: RouteModel;
  /** The path Nest serves (`/api/users/:id`), or null when part of it is not a literal. */
  path: string | null;
  app: AppModel | undefined;
  /** The pipes that run for the route, in Nest's order, as `stateward routes` names them. */
  pipes: string[];
  params: ParamView[];
};

/** The app pipeline for the routes: what every `ValidationPipe` around them is set to. */
type Pipeline =
  | {
      kind: "read";
      app: AppModel | undefined;
      pipes: readonly PipeRead[];
    }
  /** A global pipe or an app setup the pack cannot read: its findings would be guesses. */
  | { kind: "unread"; app: AppModel | undefined };

export type Model = {
  routes: RouteView[];
  /** Problems of the app as a whole, at its `NestFactory.create` call. */
  appProblems: Problem[];
  /** Places the pack could not read, each an unknown finding. */
  unknowns: Unread[];
};

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function pipelineOf(
  apps: readonly AppModel[],
  appPipes: readonly PipeRead[],
  setupUnread: boolean,
): Pipeline {
  const [app, ...others] = apps;
  if (app === undefined) return { kind: "unread", app: undefined };
  if (others.some((other) => !sameJson(other.pipes, app.pipes))) return { kind: "unread", app };
  const pipes = [...app.pipes, ...appPipes];
  if (setupUnread || pipes.some((pipe) => pipe.kind === "unread")) return { kind: "unread", app };
  return { kind: "read", app, pipes };
}

/** `/api/users/:id` from the prefix, the controller's path and the method's. */
function joinPath(parts: readonly string[]): string {
  const joined = parts
    .flatMap((part) => part.split("/"))
    .filter((part) => part !== "")
    .join("/");
  return `/${joined}`;
}

function pipeLabel(pipe: PipeRead, where: string): string {
  switch (pipe.kind) {
    case "validation": {
      const on = (
        [
          ["transform", pipe.options.transform],
          ["whitelist", pipe.options.whitelist],
          ["enableImplicitConversion", pipe.options.implicitConversion],
          ["validateCustomDecorators", pipe.options.validateCustomDecorators],
        ] as const
      )
        .filter(([, value]) => value)
        .map(([name]) => name);
      return `ValidationPipe (${where}${on.length === 0 ? "" : `: ${on.join(", ")}`})`;
    }
    case "parse":
      return `${pipe.name} (${where})`;
    case "default-value":
      return `DefaultValuePipe (${where})`;
    case "custom":
      return `${pipe.name} (${where})`;
    case "unread":
      return `a pipe stateward cannot read (${where})`;
    default: {
      const unreachable: never = pipe;
      return unreachable;
    }
  }
}

function validationPipes(pipes: readonly PipeRead[]): Extract<PipeRead, { kind: "validation" }>[] {
  return pipes.flatMap((pipe) => (pipe.kind === "validation" ? [pipe] : []));
}

/** What the `ValidationPipe`s of a parameter add up to: Nest runs each in turn. */
export type Validation = {
  runs: boolean;
  transform: boolean;
  /** Implicit conversion on a pipe that also transforms: the handler gets the converted value. */
  implicitConversion: boolean;
  /** Implicit conversion on any pipe: the validators see converted values. */
  implicitAny: boolean;
  /**
   * What the handler gets: the converted object (`transform`, as the docs state), the request's
   * value (no `transform` and no class-validator option), or, with class-validator options and no
   * `transform`, what no docs page states.
   */
  handlerGets: "converted" | "raw" | "not-stated";
  validateCustomDecorators: boolean;
  whitelist: boolean;
  /** A pipe with both `whitelist` and `forbidNonWhitelisted`: an undeclared property is a 400. */
  forbidNonWhitelisted: boolean;
};

function validationOf(options: readonly PipeOptions[]): Validation {
  return {
    runs: options.length > 0,
    transform: options.some((one) => one.transform),
    implicitConversion: options.some((one) => one.transform && one.implicitConversion),
    implicitAny: options.some((one) => one.implicitConversion),
    handlerGets: options.some((one) => one.transform)
      ? "converted"
      : options.some((one) => one.validatorOptions)
        ? "not-stated"
        : "raw",
    validateCustomDecorators: options.some((one) => one.validateCustomDecorators),
    whitelist: options.some((one) => one.whitelist),
    forbidNonWhitelisted: options.some((one) => one.whitelist && one.forbidNonWhitelisted),
  };
}

/** `ParseIntPipe` for a number, `ParseBoolPipe` for a boolean. */
function parsePipeFor(type: string): string {
  return type === "Boolean" ? "ParseBoolPipe" : "ParseIntPipe";
}

function stringText(param: ParamModel): string {
  return param.source === "param" ? "string" : "string | string[] | undefined";
}

const VALIDATE_FIX = "use a DTO class with class-validator decorators";

/**
 * Why `ValidationPipe` skips a body, as the headline says it: the decision is the metatype's
 * (`param.validates`); the written type only words it.
 */
function skippedReason(param: ParamModel, metatype: string): { reason: string; hint: string } {
  const { shape } = param;
  if (param.key !== null && shape.kind === "other" && metatype !== "Object") {
    return { reason: `is read with \`@Body("${param.key}")\``, hint: VALIDATE_FIX };
  }
  switch (shape.kind) {
    case "interface":
      return { reason: `is typed with the interface \`${shape.name}\``, hint: VALIDATE_FIX };
    case "alias":
      return { reason: `is typed with the type alias \`${shape.name}\``, hint: VALIDATE_FIX };
    case "union":
      return {
        reason: `is typed \`${param.declared}\`, which TypeScript emits as \`Object\``,
        hint: "type it with one DTO class: TypeScript emits a union as `Object`",
      };
    case "object-type":
      return { reason: "is typed with an object type", hint: VALIDATE_FIX };
    case "array":
      return {
        reason: "is typed as an array",
        hint: `use \`new ParseArrayPipe({ items: ${shape.item ?? "ItemDto"} })\``,
      };
    case "class":
    case "any-value":
    case "other":
      return {
        reason:
          metatype === "Object"
            ? `is typed \`${param.declared}\`, which TypeScript emits as \`Object\``
            : `is typed \`${param.declared}\``,
        hint: VALIDATE_FIX,
      };
    default: {
      const unreachable: never = shape;
      return unreachable;
    }
  }
}

function notValidated(param: ParamModel, reason: string, hint: string): Problem {
  return {
    message: `\`${param.name}\` ${reason}, so \`ValidationPipe\` does not validate it`,
    hint,
    location: param.location,
    related: [],
  };
}

/** "Not checked" where the docs of the project's NestJS version do not state the behaviour. */
function notStated(
  param: ParamModel,
  what: string,
  read: Extract<DocumentedRead, { kind: "unread" }>,
): Unread {
  return {
    message: `not checked: ${what}: ${read.reason}`,
    hint: read.hint,
    location: param.location,
  };
}

/** A DTO's number and boolean fields that arrive as strings and that a validator then rejects. */
function stringFields(fields: readonly DtoField[]): DtoField[] {
  return fields.filter(
    (field) =>
      (field.type === "Number" || field.type === "Boolean") &&
      field.rejectsString !== null &&
      !field.converted,
  );
}

/** What a whole value a `ValidationPipe` runs for receives, by whether its metatype is validated. */
function wholeValue(param: ParamModel, value: string): string {
  switch (param.validates.kind) {
    case "validates":
      return "validated by ValidationPipe";
    case "skips":
      return `${value}, not validated`;
    case "unread":
      return "not checked";
    default: {
      const unreachable: never = param.validates;
      return unreachable;
    }
  }
}

/**
 * A pipe whose output, as the checker compares it, is not assignable to the parameter's type.
 * `gives`: the output as the message names it (`` `number | undefined` ``, an array).
 */
function outputDiffers(param: ParamModel, pipe: string, gives: string): Problem {
  return {
    message: `\`${param.name}\` is declared \`${param.declared}\` but \`${pipe}\` gives ${gives}`,
    hint: `declare \`${param.name}\` as ${gives}, or use a pipe that gives \`${param.declared}\``,
    location: param.location,
    related: [],
  };
}

/** What a parse pipe gives, as a message names it: `` `number` ``, or an array; with `undefined` under `optional`. */
function parseGives(type: ParseOutput, optional: boolean): string {
  if (type === "array") return optional ? "an array or `undefined`" : "an array";
  return optional ? `\`${type} | undefined\`` : `\`${type}\``;
}

type Decided = { receives: string; problems: Problem[]; unknowns: Unread[]; use: DtoUse | null };

/** What a parameter receives, and what is wrong with it. */
function decide(
  param: ParamModel,
  route: RouteModel,
  controller: ControllerModel,
  pipeline: Pipeline,
  path: Path,
): Decided {
  const problems: Problem[] = [];
  const unknowns: Unread[] = [];
  let use: DtoUse | null = null;
  const done = (receives: string): Decided => ({ receives, problems, unknowns, use });

  if (param.source === "param" && param.key !== null) {
    pathProblem(param, path, controller.documented.paramKey, problems, unknowns);
  }
  if (param.source === "file") return done("the uploaded file");

  const parse = param.pipes.find((pipe) => pipe.kind === "parse");
  if (parse !== undefined) {
    if (parse.documented.kind === "unread") {
      unknowns.push(
        notStated(param, `what \`${parse.name}\` gives \`${param.name}\``, parse.documented),
      );
      return done("not checked");
    }
    if (parse.optional.kind === "on" && parse.optional.documented.kind === "unread") {
      unknowns.push(
        notStated(
          param,
          `what \`${parse.name}\` with \`optional: true\` gives \`${param.name}\``,
          parse.optional.documented,
        ),
      );
      return done("not checked");
    }
    const { gives, type } = PARSE_PIPES[parse.name];
    if (gives !== null) {
      const optional = parse.optional.kind === "on";
      // The last pipe of the parameter gives the handler its value.
      if (parse.fits === "differs" && type !== null && param.pipes.at(-1) === parse) {
        problems.push(outputDiffers(param, parse.name, parseGives(type, optional)));
      }
      return done(`${optional ? `${gives} or undefined` : gives}, from ${parse.name}`);
    }
    unknowns.push({
      message: `not checked: what \`${parse.name}\` gives \`${param.name}\`: the NestJS docs list the pipe but do not say what it returns`,
      hint: `check by hand what \`${parse.name}\` gives \`${param.name}\``,
      location: param.location,
    });
    return done("not checked");
  }
  const custom = param.pipes.find((pipe) => pipe.kind === "custom");
  if (custom !== undefined) {
    if (custom.returns !== null) {
      if (custom.fits === "differs" && param.pipes.at(-1) === custom) {
        problems.push(outputDiffers(param, custom.name, `\`${custom.returns}\``));
      }
      // A declared output with a type parameter, `any` or `unknown` says nothing to compare.
      if (custom.fits === "not-compared" && param.pipes.at(-1) === custom) {
        unknowns.push({
          message: `not checked: whether \`${param.name}\` takes what \`${custom.name}\` gives: its output \`${custom.returns}\` is not a concrete type`,
          hint: `declare a concrete return type for \`${custom.name}.transform\`, or the type arguments of \`${custom.name}\``,
          location: param.location,
        });
        return done("not checked");
      }
      return done(`${custom.returns}, from ${custom.name}`);
    }
    unknowns.push({
      message: `not checked: what \`${custom.name}\` gives \`${param.name}\`: its \`transform\` has no declared return type`,
      hint: `declare the return type of \`${custom.name}.transform\``,
      location: param.location,
    });
    return done("not checked");
  }
  const unreadPipe = param.pipes.find((pipe) => pipe.kind === "unread");
  if (unreadPipe !== undefined) {
    unknowns.push({
      message: unreadPipe.message,
      hint: unreadPipe.hint,
      location: unreadPipe.location,
    });
    return done("not checked");
  }
  if (pipeline.kind === "unread") return done("not checked");
  // A pipe of the project on the controller or the method runs for every parameter, and what it
  // gives is not read: nestjs-realworld-example-app writes its own `ValidationPipe` this way.
  const routePipe = [...controller.pipes, ...route.pipes].find(
    (pipe) => pipe.kind === "custom" || pipe.kind === "unread",
  );
  if (routePipe?.kind === "custom") {
    unknowns.push({
      message: `not checked: what \`${routePipe.name}\` gives \`${param.name}\`: it runs for every parameter of the route`,
      hint: `apply \`${routePipe.name}\` to the parameters it is for, so stateward reads what its \`transform\` returns`,
      location: param.location,
    });
    return done("not checked");
  }
  if (routePipe?.kind === "unread") {
    unknowns.push({ message: routePipe.message, hint: routePipe.hint, location: param.location });
    return done("not checked");
  }

  const pipes = validationPipes([
    ...pipeline.pipes,
    ...controller.pipes,
    ...route.pipes,
    ...param.pipes,
  ]);
  const validation = validationOf(pipes.map((pipe) => pipe.options));
  if (param.metadata.kind === "not-emitted") return done("not checked");
  const { metadata } = param;

  if (param.source === "custom") {
    if (
      param.validates.kind === "validates" &&
      validation.runs &&
      !validation.validateCustomDecorators
    ) {
      // A value a guard or a middleware put on the request (`request.user`) is not input.
      if (param.reads.kind === "request-state") return done("what the decorator returns");
      const stated = controller.documented.customNotValidated;
      if (stated.kind === "unread") {
        unknowns.push(
          notStated(param, `whether \`ValidationPipe\` validates \`${param.name}\``, stated),
        );
        return done("not checked");
      }
      if (param.reads.kind === "unread") {
        unknowns.push({
          message: `not checked: whether \`${param.decorator}\` gives \`${param.name}\` request input: ${param.reads.reason}`,
          hint: "if it returns request input, set `validateCustomDecorators: true` on the pipe",
          location: param.location,
        });
        return done("not checked");
      }
      problems.push(
        notValidated(
          param,
          `is read with the custom decorator \`${param.decorator}\``,
          "set `validateCustomDecorators: true` on the pipe",
        ),
      );
      return done("not validated");
    }
    if (!validation.runs) return done("what the decorator returns");
    return done(
      validation.validateCustomDecorators
        ? wholeValue(param, "what the decorator returns")
        : "what the decorator returns, not validated",
    );
  }

  if (
    (param.source === "param" || param.source === "query" || param.source === "headers") &&
    param.key !== null
  ) {
    const declared = metadata.withoutNullish;
    if (declared !== "Number" && declared !== "Boolean") {
      return done(
        validation.transform && metadata.type === "String" && param.source !== "headers"
          ? "string"
          : stringText(param),
      );
    }
    if (param.source === "headers") return done(stringText(param));
    const pipe = parsePipeFor(declared);
    if (validation.transform) {
      const converts = controller.documented.transformConverts;
      if (metadata.type === "Number" && converts.kind === "unread") {
        unknowns.push(notStated(param, `what \`transform\` gives \`${param.name}\``, converts));
        return done("not checked");
      }
      // The docs say `transform` converts a number string to a number; what it gives for any
      // other string, for a boolean (their only example is a number), or for a type the compiler
      // writes as `Object`, they do not say.
      unknowns.push({
        message:
          metadata.type === "Number"
            ? `not checked: what \`transform\` gives \`${param.name}\` for a value that is not a number: the NestJS docs do not say`
            : metadata.type === "Boolean"
              ? `not checked: what \`transform\` gives \`${param.name}\` as a boolean: the NestJS docs do not say`
              : `not checked: what \`transform\` gives \`${param.name}\`: TypeScript emits its type as \`${metadata.type}\`, and the NestJS docs do not say`,
        hint: `add \`${pipe}\`, which answers 400 for a value it cannot convert`,
        location: param.location,
      });
      return done(
        metadata.type === "Number"
          ? "number for a number string; not checked otherwise"
          : "not checked",
      );
    }
    const strings = controller.documented.paramsAreStrings;
    if (strings.kind === "unread") {
      unknowns.push(notStated(param, `whether Nest passes \`${param.name}\` as a string`, strings));
      return done("not checked");
    }
    // `DefaultValuePipe` replaces only a missing value: a value that is sent is still a string.
    if (param.pipes.some((one) => one.kind === "default-value")) {
      const defaults = controller.documented.defaultValue;
      if (defaults.kind === "unread") {
        unknowns.push(
          notStated(param, `what \`DefaultValuePipe\` gives \`${param.name}\``, defaults),
        );
        return done("not checked");
      }
      problems.push({
        message: `\`${param.name}\` is declared \`${param.declared}\` but Nest passes it as a string when it is sent`,
        hint: `add \`${pipe}\` after \`DefaultValuePipe\``,
        location: param.location,
        related: [],
      });
      return done(stringText(param));
    }
    const decoratorName = param.source === "param" ? "Param" : "Query";
    const pipeText =
      param.optional && param.source === "query" ? `new ${pipe}({ optional: true })` : pipe;
    problems.push({
      message: `\`${param.name}\` is declared \`${param.declared}\` but Nest passes it as a string`,
      hint: `add \`${pipe}\`: \`@${decoratorName}("${param.key}", ${pipeText})\``,
      location: param.location,
      related: [],
    });
    return done(stringText(param));
  }

  if (param.source === "body") {
    const { validates } = param;
    if (validates.kind === "unread") {
      unknowns.push({
        message: `not checked: whether \`ValidationPipe\` validates \`${param.name}\`: ${validates.reason}`,
        hint: validates.hint,
        location: param.location,
      });
      return done("not checked");
    }
    // A body declared `unknown` or `any` states that it takes any value: none differs from it.
    if (validates.kind === "skips" && param.shape.kind === "any-value") {
      return done("any JSON value, not validated");
    }
    // No `ValidationPipe` applies (global, controller, route or parameter): no pipe skips the
    // type, and a DTO class alone would validate nothing.
    if (validates.kind === "skips" && !validation.runs) {
      problems.push({
        message: `no \`ValidationPipe\` runs for \`${route.method} ${path.kind === "read" ? path.text : route.handler}\`, so \`${param.name}\` arrives as the client sent it, unvalidated`,
        hint: `add a \`ValidationPipe\` with a DTO class for \`${param.name}\`, on the route or globally`,
        location: param.location,
        related: [],
      });
      return done(param.key !== null ? "any JSON value, not validated" : "not validated");
    }
    if (validates.kind === "skips") {
      const reason = skippedReason(param, validates.metatype);
      problems.push(notValidated(param, reason.reason, reason.hint));
      return done(param.key !== null ? "any JSON value, not validated" : "not validated");
    }
  }

  if (
    param.shape.kind !== "class" ||
    param.validates.kind !== "validates" ||
    (param.source !== "body" && param.source !== "query")
  ) {
    const value = param.source === "body" ? "the request body" : "the request's values";
    return done(validation.runs ? wholeValue(param, value) : value);
  }
  const multipart = route.multipart || controller.multipart;
  use = {
    dto: param.shape.dto,
    source: param.source,
    multipart: param.source === "body" && multipart,
    validation,
    pipes,
    forbidsStated: controller.documented.forbidsNonWhitelisted,
  };
  // No `ValidationPipe` at all is one finding for the app (`appProblems`), not one per parameter.
  if (!validation.runs) return done("not validated");
  const where =
    param.source === "query"
      ? "in the query string"
      : multipart
        ? "in multipart form data"
        : undefined;
  // Implicit conversion converts the fields before validation, with `transform` or not (probe
  // slice2e.ts); an empty value becoming `0` is `nestjs/conversion-gives-wrong-value`'s.
  const strings = controller.documented.paramsAreStrings;
  if (param.source === "query" && strings.kind === "unread" && !validation.implicitAny) {
    if (stringFields(param.shape.dto.fields).length > 0) {
      unknowns.push(
        notStated(param, `whether the fields of \`${param.name}\` arrive as strings`, strings),
      );
    }
  } else if (where !== undefined && !validation.implicitAny) {
    for (const field of stringFields(param.shape.dto.fields)) {
      const type = field.type === "Boolean" ? "Boolean" : "Number";
      problems.push({
        // With `@IsOptional()` a request without the field passes: only those that send it fail.
        message: `\`${field.name}\` is a string ${where}, so \`${field.rejectsString ?? ""}\` rejects every request${
          field.validators.some((validator) => validator.kind === "optional")
            ? ` that sends \`${field.name}\``
            : ""
        }`,
        // `@Type(() => Boolean)` turns `"false"` into `true` (`nestjs/conversion-gives-wrong-value`).
        hint:
          type === "Boolean"
            ? `convert \`${field.name}\` explicitly: \`@Transform(({ value }) => value === "true" ? true : value === "false" ? false : value)\``
            : `add \`@Type(() => ${type})\` to \`${field.name}\``,
        location: param.location,
        related: [{ location: field.location, message: `\`${field.name}\` is declared here` }],
      });
    }
  }
  return done(
    `validated by ValidationPipe${where === undefined ? "" : ` (fields are strings ${where})`}`,
  );
}

/**
 * The names a route path gives `@Param`: `:id`, and a named wildcard (`*path`, `{*path}`); null
 * when the path has a pattern whose names are not read (an unnamed `*`, a regex group).
 */
function pathNames(path: string): string[] | null {
  if (/\*(?!\w)|\(/.test(path)) return null;
  return [...path.matchAll(/[:*](\w+)/g)].flatMap((match) =>
    match[1] === undefined ? [] : [match[1]],
  );
}

/** `@Param("id")` on a route whose path has no `:id`. */
function pathProblem(
  param: ParamModel,
  path: Path,
  paramKey: DocumentedRead,
  problems: Problem[],
  unknowns: Unread[],
): void {
  if (param.key === null) return;
  const head = `not checked: whether \`@Param("${param.key}")\` is in the route path`;
  // A name in the parts that are read is in the path, whatever the other parts hold.
  if (path.kind === "unread" && pathNames(joinPath(path.parts))?.includes(param.key) === true) {
    return;
  }
  if (path.kind === "unread") {
    unknowns.push({
      message: `${head}: ${path.reason}`,
      hint: path.hint,
      location: param.location,
    });
    return;
  }
  const names = pathNames(path.text);
  if (names === null) {
    unknowns.push({
      message: `${head}: \`${path.text}\` has a pattern whose names stateward does not read`,
      hint: "name each parameter of the path: `:id`, or `*path` for a wildcard",
      location: param.location,
    });
    return;
  }
  if (names.includes(param.key)) return;
  if (paramKey.kind === "unread") {
    unknowns.push(notStated(param, `what \`@Param("${param.key}")\` reads`, paramKey));
    return;
  }
  problems.push({
    message: `\`@Param("${param.key}")\` is not in the route path \`${path.text}\`, so \`${param.name}\` is always \`undefined\``,
    hint:
      names.length === 0
        ? `add \`:${param.key}\` to the route path`
        : `use ${names.map((name) => `\`@Param("${name}")\``).join(" or ")}`,
    location: param.location,
    related: [],
  });
}

/** A route's full path, or why it is not read, with the parts of it that are read. */
type Path =
  | { kind: "read"; text: string }
  | { kind: "unread"; reason: string; hint: string; parts: string[] };

const LITERAL_PATHS = {
  reason: "the path is not a string literal",
  hint: "write the paths of `@Controller` and the route decorator as string literals",
};

/**
 * The path `RouterModule.register` puts before each controller of the modules it names, from the
 * modules' `controllers`; `unread` when a registration, or a module it names, is not read.
 */
type RouterPrefixes =
  | { kind: "read"; prefixes: ReadonlyMap<ClassKey, string> }
  | { kind: "unread"; reason: string; hint: string };

function routerPrefixesOf(files: readonly FileModel[]): RouterPrefixes {
  const modules = new Map(files.flatMap((file) => file.modules).map((one) => [one.key, one]));
  const prefixes = new Map<ClassKey, string>();
  const unreadModule = {
    kind: "unread" as const,
    reason: "a module `RouterModule.register` names lists its controllers in a form not read",
    hint: "list the module's controllers as an array of class names in `@Module`",
  };
  const walk = (routes: readonly RouterRoute[], base: string): RouterPrefixes | undefined => {
    for (const route of routes) {
      const full = joinPath([base, route.path]);
      if (route.module !== null) {
        const module = modules.get(route.module);
        if (module === undefined || module.controllers === null) return unreadModule;
        for (const controller of module.controllers) prefixes.set(controller, full);
      }
      const inner = walk(route.children, full);
      if (inner !== undefined) return inner;
    }
    return undefined;
  };
  for (const registration of files.flatMap((file) => file.routers)) {
    if (registration.kind === "unread") {
      return {
        kind: "unread",
        reason: `the routes of \`${registration.written}\` are not read`,
        hint: "write the routes of `RouterModule.register` as an array literal with string paths",
      };
    }
    const stopped = walk(registration.routes, "");
    if (stopped !== undefined) return stopped;
  }
  return { kind: "read", prefixes };
}

/** Every route of the project, with what each parameter receives, from every file's model. */
export function buildModel(summaries: ReadonlyMap<string, FileModel>): Model {
  const files = [...summaries.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const apps = files.flatMap(([, model]) => model.apps);
  const appPipes = files.flatMap(([, model]) => model.appPipes);
  const setupUnread = files.flatMap(([, model]) => model.unread);
  const controllers = files.flatMap(([, model]) => model.controllers);
  const unknowns: Unread[] = [...setupUnread];
  for (const pipe of [...apps.flatMap((app) => app.pipes), ...appPipes]) {
    if (pipe.kind === "unread") {
      unknowns.push({ message: pipe.message, hint: pipe.hint, location: pipe.location });
    }
  }
  const [firstApp, ...otherApps] = apps;
  const differing = otherApps.some(
    (other) => firstApp !== undefined && !sameJson(other.pipes, firstApp.pipes),
  );
  const router = routerPrefixesOf(files.map(([, model]) => model));
  const routes: RouteView[] = [];
  for (const controller of controllers) {
    const pipeline = pipelineOf(apps, appPipes, setupUnread.length > 0);
    if (controller.routes.length > 0) {
      if (firstApp === undefined) {
        unknowns.push({
          message: `not checked: the global pipes of the app that serves \`${controller.name}\`: no \`NestFactory.create\` call in the project serves HTTP`,
          hint: "run stateward on the project that calls `NestFactory.create`",
          location: controller.location,
        });
      } else if (differing) {
        unknowns.push({
          message: `not checked: which of ${String(apps.length)} apps serves \`${controller.name}\`: their global pipes differ`,
          hint: "give each app its own tsconfig and check it separately",
          location: controller.location,
        });
      }
      if (controller.metadataOff) {
        unknowns.push({
          message: `not checked: what \`${controller.name}\`'s handlers receive: the build does not emit decorator metadata`,
          hint: "turn on `emitDecoratorMetadata` and `experimentalDecorators` in tsconfig.json; without them `ValidationPipe` validates no parameter",
          location: controller.location,
        });
      }
    }
    for (const route of controller.routes) {
      const app = pipeline.app;
      const readParts = [
        app?.prefix ?? "",
        router.kind === "read" ? (router.prefixes.get(controller.key) ?? "") : "",
        controller.prefix ?? "",
        route.path ?? "",
      ];
      const fullPath: Path =
        router.kind === "unread"
          ? { ...router, parts: readParts }
          : controller.prefix === null || route.path === null || app?.prefixUnread === true
            ? { kind: "unread", ...LITERAL_PATHS, parts: readParts }
            : {
                kind: "read",
                text: joinPath([
                  app?.prefix ?? "",
                  router.prefixes.get(controller.key) ?? "",
                  controller.prefix,
                  route.path,
                ]),
              };
      const path = fullPath.kind === "read" ? fullPath.text : null;
      const pipes = [
        ...(pipeline.kind === "read"
          ? pipeline.pipes.map((pipe) => pipeLabel(pipe, "global"))
          : ["global pipes not read"]),
        ...controller.pipes.map((pipe) => pipeLabel(pipe, "controller")),
        ...route.pipes.map((pipe) => pipeLabel(pipe, "method")),
      ];
      const params = route.params.map((param): ParamView => {
        if (controller.metadataOff) {
          const decided = decide(param, route, controller, { kind: "unread", app }, fullPath);
          return {
            param,
            receives: "not checked",
            problems: decided.problems,
            unknowns: decided.unknowns,
            use: null,
          };
        }
        return { param, ...decide(param, route, controller, pipeline, fullPath) };
      });
      routes.push({ controller, route, path, app, pipes, params });
    }
  }
  return { routes, appProblems: unvalidated(routes), unknowns };
}

function plural(count: number, one: string, many = `${one}s`): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

const GLOBAL_PIPE =
  "`app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))`";

/** Whether a DTO, or a nested DTO of it, has a property no class-validator decorator is on. */
function hasUnvalidatedField(dto: DtoClass, depth = 0): boolean {
  return dto.fields.some(
    (field) =>
      field.validators.length === 0 ||
      (field.nested !== null && depth < 4 && hasUnvalidatedField(field.nested, depth + 1)),
  );
}

/**
 * The fix for routes no `ValidationPipe` runs for. `whitelist` strips every property that has no
 * validator, and `forbidNonWhitelisted` rejects a request that sends one, so DTOs with such
 * properties need validators first: the first is named, the others counted.
 */
function unvalidatedHint(views: readonly RouteView[]): string {
  const names = [
    ...new Set(
      views.flatMap((view) =>
        view.params.flatMap((param) =>
          param.use !== null && !param.use.validation.runs && hasUnvalidatedField(param.use.dto)
            ? [param.use.dto.name]
            : [],
        ),
      ),
    ),
  ];
  const [first] = names;
  if (first === undefined) return `add ${GLOBAL_PIPE}`;
  const more = names.length - 1;
  const which =
    more === 0 ? `\`${first}\`` : `\`${first}\` and ${plural(more, "more DTO", "more DTOs")}`;
  return `add validators to ${which}, then ${GLOBAL_PIPE}`;
}

/** The routes whose DTOs no `ValidationPipe` reads: one finding at the app that serves them. */
function unvalidated(routes: readonly RouteView[]): Problem[] {
  const byApp = new Map<AppModel, RouteView[]>();
  for (const view of routes) {
    if (view.app === undefined) continue;
    if (!view.params.some((param) => param.use !== null && !param.use.validation.runs)) continue;
    byApp.set(view.app, [...(byApp.get(view.app) ?? []), view]);
  }
  return [...byApp].map(([app, views]) => ({
    message:
      views.length === 1
        ? "no `ValidationPipe` runs for 1 route, so its DTO is not validated"
        : `no \`ValidationPipe\` runs for ${plural(views.length, "route")}, so their DTOs are not validated`,
    hint: unvalidatedHint(views),
    location: app.location,
    related: views.flatMap((view) =>
      view.params.flatMap((param) =>
        param.use === null || param.use.validation.runs
          ? []
          : [
              {
                location: param.param.location,
                message: `\`${view.route.method} ${view.path ?? view.route.handler}\` reads \`${param.param.name}\` as \`${param.use.dto.name}\``,
              },
            ],
      ),
    ),
  }));
}
