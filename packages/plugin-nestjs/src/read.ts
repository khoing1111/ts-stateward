// Reads one file into its part of the route model (model.ts): the app setup of a
// `NestFactory.create` call, `APP_PIPE` providers, and every controller with its routes.
import path from "node:path";
import ts from "@stateward/core/typescript";
import { isPlatformDeclaration } from "@stateward/core";
import type { FileContext, Location, TypeQueries } from "@stateward/core";
import { dtoClass, metadataOf } from "./dto.js";
import {
  calleeName,
  classChainOf,
  constValue,
  declaredAs,
  decoratorCall,
  importsNest,
  isAppMethod,
  isFrom,
  literalText,
  nestVersionOf,
  oneLine,
  originOf,
  unwrapped,
} from "./nest.js";
import type { NestPackage, NestVersion } from "./nest.js";
import {
  classDecoratedWith,
  decoratedWith,
  guardOf,
  markedGuardOf,
  userReadsOf,
} from "./read-guards.js";
import { httpCodeOf, interceptorOf, passesThrough, returnsValue } from "./read-response.js";
import { customDecoratorReads } from "./read-custom.js";
import {
  CREATE_DECORATOR,
  DOCUMENTED,
  documentedFor,
  statedFor,
  PARAM_DECORATORS,
  PARSE_OPTIONAL,
  PARSE_PIPES,
  ROUTE_DECORATORS,
  SCHEMA_PIPE,
  DEFAULT_VALUE_PIPE,
  VALIDATION_PIPE_OWN_OPTIONS,
  VALIDATION_PIPE_SKIPS,
  versioned,
  FILE_INTERCEPTORS,
  APP_TYPES,
} from "./facts.js";
import { providerOf, shutdownClassOf, tokenProviderOf } from "./read-scope.js";
import { configReadOf, emptyConfig, envReadOf, readForRoot } from "./read-config.js";
import {
  passportPropertyOf,
  returnsOf,
  strategyOf,
  userMiddlewareOf,
  userParamsOf,
} from "./read-user.js";
import type {
  AppModel,
  AppShutdown,
  ClassKey,
  ModuleImports,
  ModuleModel,
  RouterRegistration,
  RouterRoute,
  ControllerModel,
  CustomReads,
  DocumentedKey,
  DocumentedRead,
  Fit,
  FileModel,
  GuardRef,
  InterceptorRef,
  Metadata,
  ParamModel,
  ParsePipeName,
  PipeOptions,
  PipeRead,
  RouteModel,
  Shape,
  Source,
  Unread,
  UnloadedLine,
  Validates,
} from "./model.js";

const ROUTE_NAMES: ReadonlySet<string> = new Set(Object.keys(ROUTE_DECORATORS));
const PARAM_NAMES: ReadonlySet<string> = new Set(Object.keys(PARAM_DECORATORS));

function isParsePipe(name: string): name is ParsePipeName {
  return Object.hasOwn(PARSE_PIPES, name);
}

const DEFAULT_OPTIONS: PipeOptions = {
  transform: false,
  validatorOptions: false,
  implicitConversion: false,
  validateCustomDecorators: false,
  whitelist: false,
  forbidNonWhitelisted: false,
};

/** What the options of a `ValidationPipe` are written as, read; or why not. */
type OptionsRead = { kind: "read"; options: PipeOptions } | { kind: "unread"; at: ts.Node };

function locationOf(node: ts.Node, file: string): Location {
  return { file, start: node.getStart(), end: node.getEnd() };
}

/** A boolean option written as `true` or `false`; undefined when written otherwise. */
function booleanOf(node: ts.Expression): boolean | undefined {
  const bare = unwrapped(node);
  if (bare.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (bare.kind === ts.SyntaxKind.FalseKeyword) return false;
  return undefined;
}

/** The object literal `node` is, or that the `const` it names holds. */
function objectLiteral(
  types: TypeQueries,
  node: ts.Expression,
): ts.ObjectLiteralExpression | undefined {
  const bare = unwrapped(node);
  if (ts.isObjectLiteralExpression(bare)) return bare;
  const held = constValue(types, bare);
  return held !== undefined && ts.isObjectLiteralExpression(held) ? held : undefined;
}

const OPTION_KEYS: Readonly<
  Record<string, "transform" | "validateCustomDecorators" | "whitelist" | "forbidNonWhitelisted">
> = {
  transform: "transform",
  validateCustomDecorators: "validateCustomDecorators",
  whitelist: "whitelist",
  forbidNonWhitelisted: "forbidNonWhitelisted",
};

/** The options of `new ValidationPipe(arg)` that decide what a handler receives. */
function pipeOptions(types: TypeQueries, argument: ts.Expression | undefined): OptionsRead {
  if (argument === undefined) return { kind: "read", options: DEFAULT_OPTIONS };
  const literal = objectLiteral(types, argument);
  if (literal === undefined) return { kind: "unread", at: argument };
  const options = { ...DEFAULT_OPTIONS };
  for (const property of literal.properties) {
    if (!ts.isPropertyAssignment(property)) return { kind: "unread", at: property };
    const name = ts.isIdentifier(property.name) ? property.name.text : literalText(property.name);
    if (name === undefined) return { kind: "unread", at: property };
    if (name === "transformOptions") {
      const inner = objectLiteral(types, property.initializer);
      if (inner === undefined) return { kind: "unread", at: property.initializer };
      for (const option of inner.properties) {
        if (!ts.isPropertyAssignment(option)) return { kind: "unread", at: option };
        if (!ts.isIdentifier(option.name) || option.name.text !== "enableImplicitConversion") {
          continue;
        }
        const value = booleanOf(option.initializer);
        if (value === undefined) return { kind: "unread", at: option.initializer };
        options.implicitConversion = value;
      }
      continue;
    }
    if (!VALIDATION_PIPE_OWN_OPTIONS.has(name)) options.validatorOptions = true;
    const key = OPTION_KEYS[name];
    if (key === undefined) continue;
    const value = booleanOf(property.initializer);
    if (value === undefined) return { kind: "unread", at: property.initializer };
    options[key] = value;
  }
  return { kind: "read", options };
}

const PIPE_TRANSFORM: ReadonlySet<string> = new Set(["PipeTransform"]);

/**
 * What a pipe class gives, as its types declare it: what its `transform` is declared to return,
 * or else the output of its `PipeTransform<In, Out>`, read through the checker. A type parameter of
 * the class reads as the type argument written (`new DayPipe<Date>()`), else its default.
 */
type DeclaredOutput =
  | { kind: "typed"; text: string; node: ts.TypeNode }
  /** `any` or `unknown`: the type states nothing about the value. */
  | { kind: "open"; text: string }
  /** A type parameter with no default and no type argument written. */
  | { kind: "type-parameter"; name: string }
  | { kind: "none" };

function declaredOutput(
  types: TypeQueries,
  declaration: ts.ClassDeclaration,
  typeArguments: ts.NodeArray<ts.TypeNode> | undefined,
): DeclaredOutput {
  const transform = declaration.members.find(
    (member): member is ts.MethodDeclaration =>
      ts.isMethodDeclaration(member) &&
      ts.isIdentifier(member.name) &&
      member.name.text === "transform",
  );
  const implemented = declaration.heritageClauses
    ?.flatMap((clause) => clause.types)
    .find(
      (written) =>
        isFrom(types, calleeName(written.expression), "@nestjs/common", PIPE_TRANSFORM) !==
        undefined,
    )?.typeArguments?.[1];
  const declared = transform?.type ?? implemented;
  if (declared === undefined) return { kind: "none" };
  const resolved = classTypeArgument(declaration, declared, typeArguments);
  if (resolved.kind === "type-parameter") return resolved;
  const text = types.typeTextOf(resolved.node);
  return types.isOpenType(resolved.node)
    ? { kind: "open", text }
    : { kind: "typed", text, node: resolved.node };
}

/** A type node that names a type parameter of the class, as the type argument written or its default. */
function classTypeArgument(
  declaration: ts.ClassDeclaration,
  node: ts.TypeNode,
  typeArguments: ts.NodeArray<ts.TypeNode> | undefined,
): { kind: "node"; node: ts.TypeNode } | { kind: "type-parameter"; name: string } {
  if (!ts.isTypeReferenceNode(node) || !ts.isIdentifier(node.typeName))
    return { kind: "node", node };
  const name = node.typeName.text;
  const index = declaration.typeParameters?.findIndex((one) => one.name.text === name) ?? -1;
  const parameter = declaration.typeParameters?.[index];
  if (parameter === undefined) return { kind: "node", node };
  const given = typeArguments?.[index] ?? parameter.default;
  return given === undefined ? { kind: "type-parameter", name } : { kind: "node", node: given };
}

/** Whether a pipe's declared output is assignable to the parameter it is applied to. */
function fitOf(
  types: TypeQueries,
  output: Parameters<TypeQueries["valueAssignableTo"]>[0] | undefined,
  orUndefined: boolean,
  target: ts.ParameterDeclaration | undefined,
): Fit {
  if (output === undefined || target === undefined) return "not-compared";
  const fits = types.valueAssignableTo(output, orUndefined, target.name);
  return fits === undefined ? "not-compared" : fits ? "fits" : "differs";
}

/** A pipe class of the project or of a package with a typed output: what it gives, compared. */
function typedPipe(
  types: TypeQueries,
  name: string,
  output: Extract<DeclaredOutput, { kind: "typed" }>,
  location: Location,
  target: ts.ParameterDeclaration | undefined,
): PipeRead {
  return {
    kind: "custom",
    name,
    returns: output.text,
    location,
    fits: fitOf(types, output.node, false, target),
  };
}

/** A pipe class of a package, judged by the output its types declare; never by its code. */
function packagePipe(
  types: TypeQueries,
  pipe: { name: string; declaration: ts.ClassDeclaration },
  typeArguments: ts.NodeArray<ts.TypeNode> | undefined,
  location: Location,
  target: ts.ParameterDeclaration | undefined,
): PipeRead {
  const output = declaredOutput(types, pipe.declaration, typeArguments);
  if (output.kind === "typed") return typedPipe(types, pipe.name, output, location, target);
  const why =
    output.kind === "open"
      ? `its output is declared \`${output.text}\``
      : output.kind === "type-parameter"
        ? `its output is \`${output.name}\`, a type parameter with no default`
        : "its types declare no output";
  return {
    kind: "unread",
    message: `not checked: what the pipe \`${pipe.name}\` does to the value: ${why}`,
    hint: `check by hand what \`${pipe.name}\` gives the parameter`,
    location,
  };
}

const UNREAD_PIPE = {
  message:
    "not checked: what the pipe does to the value: it is neither a pipe class nor `new` with one",
  hint: "use a pipe class, or `new` with one, written where it is applied",
};

/**
 * One pipe argument (`ParseIntPipe`, `new ValidationPipe({ … })`, `new MyPipe()`), read. `target`:
 * the parameter it is applied to, whose type what the pipe gives is compared with.
 */
function pipeOf(
  ctx: FileContext,
  argument: ts.Expression,
  target?: ts.ParameterDeclaration,
): PipeRead {
  const { types } = ctx;
  const location = locationOf(argument, ctx.file);
  const held = constValue(types, argument);
  const given = held !== undefined && ts.isNewExpression(held) ? held : unwrapped(argument);
  // A call to a function of the project is read as the `new` it returns (`IdPipe()`).
  const created = ts.isCallExpression(given) ? createdBy(types, given) : undefined;
  if (created?.kind === "options-differ") {
    return {
      kind: "unread",
      message: `not checked: what the pipe \`${created.name}\` does to the value: the factory's \`return\`s give it different options`,
      hint: "write the pipe where it is applied, or one factory for each set of options",
      location,
    };
  }
  const written = created?.kind === "new" ? created.node : given;
  const isNew = ts.isNewExpression(written);
  const callee = isNew ? calleeName(written.expression) : written;
  const declared = declaredAs(types, callee);
  if (declared.kind === "package" && declared.package === "@nestjs/common") {
    const firstArgument = isNew ? written.arguments?.[0] : undefined;
    if (declared.name === "ValidationPipe") {
      return validationPipeOf(ctx, firstArgument, location);
    }
    if (declared.name === SCHEMA_PIPE.name) {
      return schemaPipe(declared.name, location);
    }
    if (declared.name === DEFAULT_VALUE_PIPE.name) return { kind: "default-value" };
    if (isParsePipe(declared.name)) {
      const options = firstArgument === undefined ? undefined : objectLiteral(types, firstArgument);
      const property = (name: string): ts.Expression | undefined =>
        options?.properties.find(
          (one): one is ts.PropertyAssignment =>
            ts.isPropertyAssignment(one) && ts.isIdentifier(one.name) && one.name.text === name,
        )?.initializer;
      const optional = property("optional");
      const on = optional !== undefined && booleanOf(optional) === true;
      const documented = parsePipeDocumented(declared.name, ctx.file);
      const optionalRead = on ? optionalDocumented(ctx.file) : undefined;
      const output = PARSE_PIPES[declared.name].type ?? undefined;
      // Compared only where the docs state what the pipe gives, with `optional` too.
      const stated = documented.kind === "stated" && optionalRead?.kind !== "unread";
      return {
        kind: "parse",
        name: declared.name,
        optional:
          optionalRead === undefined ? { kind: "off" } : { kind: "on", documented: optionalRead },
        documented,
        fits: stated ? fitOf(types, output, on, target) : "not-compared",
      };
    }
  }
  if (declared.kind === "own" && ts.isClassDeclaration(declared.node)) {
    const base = pipeBase(ctx, declared.node, isNew ? written.arguments : undefined);
    if (base?.kind === "validation") return validationPipeOf(ctx, base.options, location);
    if (base?.kind === "schema") return schemaPipe(declared.name, location);
    if (base?.kind === "unread") {
      return {
        kind: "unread",
        message: `not checked: what the pipe \`${declared.name}\` does to the value: ${base.reason}`,
        hint: "extend `ValidationPipe` nearer to the pipe: fewer base classes between them",
        location,
      };
    }
    const output = declaredOutput(types, declared.node, isNew ? written.typeArguments : undefined);
    return output.kind === "typed"
      ? typedPipe(types, declared.name, output, location, target)
      : { kind: "custom", name: declared.name, returns: null, location, fits: "not-compared" };
  }
  const packaged = packageClass(types, callee, isNew);
  if (packaged?.declaration !== undefined) {
    const typeArguments = isNew ? written.typeArguments : undefined;
    return packagePipe(
      types,
      { name: packaged.name, declaration: packaged.declaration },
      typeArguments,
      location,
      target,
    );
  }
  if (packaged !== undefined) {
    return {
      kind: "unread",
      message: `not checked: what the pipe \`${packaged.name}\` does to the value: its types declare no pipe class`,
      hint: `check by hand what \`${packaged.name}\` gives the parameter`,
      location,
    };
  }
  return { ...UNREAD_PIPE, kind: "unread", location };
}

/**
 * What a call to a function of the project returns, when every `return` of it is `new` with one
 * class (`const IdPipe = () => new ZodValidationPipe(IdSchema)`): that `new`, as the function
 * writes it; `options-differ` when the `return`s give the class different arguments. Undefined
 * for a function of a package, or one that returns anything else.
 */
function createdBy(
  types: TypeQueries,
  call: ts.CallExpression,
): { kind: "new"; node: ts.NewExpression } | { kind: "options-differ"; name: string } | undefined {
  const held = constValue(types, call.expression);
  const found = declaredAs(types, calleeName(call.expression));
  const fn =
    held !== undefined && (ts.isArrowFunction(held) || ts.isFunctionExpression(held))
      ? held
      : found.kind === "own" && ts.isFunctionDeclaration(found.node)
        ? found.node
        : undefined;
  if (fn === undefined) return undefined;
  const returned = returnsOf(fn).map(unwrapped);
  const [first] = returned;
  if (first === undefined || !ts.isNewExpression(first)) return undefined;
  // One class: every `new` names the same declaration, of the project or of a package.
  const classOf = (created: ts.NewExpression): ts.Node | undefined => {
    const origin = originOf(types, calleeName(created.expression));
    return origin.kind === "own"
      ? origin.node
      : origin.kind === "package"
        ? origin.declaration
        : undefined;
  };
  const created = classOf(first);
  const news = returned.filter(ts.isNewExpression);
  const same =
    created !== undefined &&
    news.length === returned.length &&
    news.every((one) => classOf(one) === created);
  if (!same) return undefined;
  // The options as written: the type arguments and the arguments, on one line.
  const options = (one: ts.NewExpression): string =>
    [...(one.typeArguments ?? []), ...(one.arguments ?? [])].map(oneLine).join(", ");
  const written = options(first);
  return news.every((one) => options(one) === written)
    ? { kind: "new", node: first }
    : { kind: "options-differ", name: oneLine(calleeName(first.expression)) };
}

/**
 * A class declared in a package (`new TimezoneValidator()` from a private package): its name, and
 * its class declaration in the package's types when it has one. `isNew`: the class is constructed
 * there, so whatever declares the name constructs a pipe.
 */
function packageClass(
  types: TypeQueries,
  callee: ts.Node,
  isNew: boolean,
): { name: string; declaration: ts.ClassDeclaration | undefined } | undefined {
  const symbol = types.symbolAt(callee);
  if (symbol === undefined) return undefined;
  const declaration = types.declarationOf(symbol);
  if (declaration === undefined || types.isOwnFile(declaration.file)) return undefined;
  const node = declaration.node;
  if (ts.isClassDeclaration(node)) return { name: symbol.name, declaration: node };
  return isNew ? { name: symbol.name, declaration: undefined } : undefined;
}

function validationPipeOf(
  ctx: FileContext,
  argument: ts.Expression | undefined,
  location: Location,
): PipeRead {
  const read = pipeOptions(ctx.types, argument);
  return read.kind === "read"
    ? { kind: "validation", options: read.options, location }
    : {
        kind: "unread",
        message:
          "not checked: the options of the `ValidationPipe`: they are not an object literal or a `const` holding one",
        hint: "write them as an object literal, or a `const` holding one, with `true` or `false` for each option",
        location: locationOf(read.at, ctx.file),
      };
}

/**
 * `StandardSchemaValidationPipe` (`@nestjs/common` 12) validates a parameter against the schema
 * Nest passes with it (`@Body({ schema })`, or one a library attaches) and returns any other
 * value unchanged; the pack does not read schemas.
 */
function schemaPipe(name: string, location: Location): PipeRead {
  return {
    kind: "unread",
    message: `not checked: what \`${name}\` gives the handlers: stateward does not read the schemas it validates against`,
    hint: "validate the parameter with `ValidationPipe` and a class-validator DTO class",
    location,
  };
}

/** What a project pipe class is built on, when it is one of Nest's validation pipes. */
type PipeBase =
  | { kind: "validation"; options: ts.Expression | undefined }
  | { kind: "schema" }
  | { kind: "unread"; reason: string }
  | undefined;

/**
 * `class GlobalPipe extends ValidationPipe { constructor() { super({ … }) } }`, through classes of
 * the project: the options the base gets, from the nearest constructor's `super(…)`, else from
 * `new GlobalPipe(…)`. A class that writes its own `transform` is a custom pipe.
 */
function pipeBase(
  ctx: FileContext,
  node: ts.ClassDeclaration,
  args: ts.NodeArray<ts.Expression> | undefined,
): PipeBase {
  const chain = classChainOf(ctx.types, node);
  if (chain.kind === "unread") return { kind: "unread", reason: chain.reason };
  const { classes, base } = chain.value;
  if (
    classes.some((at) =>
      at.members.some(
        (member) => ts.isMethodDeclaration(member) && member.name.getText() === "transform",
      ),
    )
  ) {
    return undefined;
  }
  const constructor = classes.flatMap((at) => at.members.filter(ts.isConstructorDeclaration))[0];
  const options = constructor === undefined ? args?.[0] : superArgument(constructor);
  if (base === undefined) return undefined;
  const found = declaredAs(ctx.types, calleeName(base));
  if (found.kind === "package" && found.package === "@nestjs/common") {
    if (found.name === "ValidationPipe") return { kind: "validation", options };
    if (found.name === SCHEMA_PIPE.name) return { kind: "schema" };
  }
  return undefined;
}

/** The first argument of the `super(…)` call in a constructor; undefined when it has none. */
function superArgument(constructor: ts.ConstructorDeclaration): ts.Expression | undefined {
  for (const statement of constructor.body?.statements ?? []) {
    if (
      ts.isExpressionStatement(statement) &&
      ts.isCallExpression(statement.expression) &&
      statement.expression.expression.kind === ts.SyntaxKind.SuperKeyword
    ) {
      return statement.expression.arguments[0];
    }
  }
  return undefined;
}

/** The decorators of a node that call `names` of `pkg`, with the name each resolves to. */
function decoratorsFrom(
  types: TypeQueries,
  node: ts.HasDecorators,
  pkg: NestPackage,
  names: ReadonlySet<string>,
): { name: string; call: ts.CallExpression | undefined; decorator: ts.Decorator }[] {
  return (ts.getDecorators(node) ?? []).flatMap((decorator) => {
    const call = decoratorCall(decorator);
    const name = isFrom(types, calleeName(call?.expression ?? decorator.expression), pkg, names);
    return name === undefined ? [] : [{ name, call, decorator }];
  });
}

const USE_PIPES: ReadonlySet<string> = new Set(["UsePipes"]);
const USE_INTERCEPTORS: ReadonlySet<string> = new Set(["UseInterceptors"]);

function usedPipes(ctx: FileContext, node: ts.HasDecorators): PipeRead[] {
  return decoratorsFrom(ctx.types, node, "@nestjs/common", USE_PIPES).flatMap(({ call }) =>
    (call?.arguments ?? []).map((argument) => pipeOf(ctx, argument)),
  );
}

const FILE_INTERCEPTOR_NAMES: ReadonlySet<string> = new Set(Object.keys(FILE_INTERCEPTORS));

/**
 * The file interceptors (`FileInterceptor("file")`) among the node's `@UseInterceptors`: whether
 * one makes the body multipart, and, as an unread pipe, each whose docs the NestJS version the
 * file runs does not have.
 */
function fileInterceptorsOf(
  ctx: FileContext,
  node: ts.HasDecorators,
): { multipart: boolean; unread: PipeRead[] } {
  const found = decoratorsFrom(ctx.types, node, "@nestjs/common", USE_INTERCEPTORS).flatMap(
    ({ call }) =>
      (call?.arguments ?? []).flatMap((argument) => {
        const bare = unwrapped(argument);
        if (!ts.isCallExpression(bare)) return [];
        const name = isFrom(
          ctx.types,
          calleeName(bare.expression),
          "@nestjs/platform-express",
          FILE_INTERCEPTOR_NAMES,
        );
        const fact = name === undefined ? undefined : FILE_INTERCEPTORS[name];
        return name === undefined || fact === undefined ? [] : [{ name, fact, at: bare }];
      }),
  );
  const unread: PipeRead[] = [];
  for (const { name, fact, at } of found) {
    const stated = statedFor(
      {
        package: "@nestjs/common",
        what: `whether \`${name}\` reads a multipart body`,
        range: fact.range,
        page: fact.evidence,
        value: true,
      },
      ctx.file,
    );
    if (stated.kind === "known") continue;
    unread.push({
      kind: "unread",
      message: `not checked: whether \`${name}\` makes the body multipart form data: ${stated.reason}`,
      hint: stated.hint ?? "install `@nestjs/common`",
      location: locationOf(at, ctx.file),
    });
  }
  return { multipart: found.length > 0, unread };
}

/** What the declared type of a parameter is, for whether `ValidationPipe` validates it. */
function shapeOf(ctx: FileContext, parameter: ts.ParameterDeclaration, metadata: Metadata): Shape {
  const written = parameter.type;
  if (written === undefined) return { kind: "other" };
  let node = written;
  while (ts.isParenthesizedTypeNode(node)) node = node.type;
  if (ctx.types.isOpenType(node)) return { kind: "any-value" };
  if (metadata.kind === "emitted" && metadata.isClass && ts.isTypeReferenceNode(node)) {
    const found = declaredAs(ctx.types, node.typeName);
    const name = oneLine(node.typeName);
    const dto =
      found.kind === "own" && ts.isClassDeclaration(found.node)
        ? dtoClass(ctx.types, found.node)
        : { name, location: locationOf(node, ctx.file), fields: [], unread: [] };
    return { kind: "class", name, dto };
  }
  if (metadata.kind === "emitted" && metadata.type === "Array") {
    const item = ts.isArrayTypeNode(node)
      ? node.elementType
      : ts.isTypeReferenceNode(node)
        ? node.typeArguments?.[0]
        : undefined;
    return { kind: "array", item: item === undefined ? null : oneLine(item) };
  }
  if (ts.isUnionTypeNode(node)) return { kind: "union" };
  if (ts.isTypeLiteralNode(node)) return { kind: "object-type" };
  if (ts.isTypeReferenceNode(node)) {
    const found = declaredAs(ctx.types, node.typeName);
    if (found.kind === "own" && ts.isInterfaceDeclaration(found.node)) {
      return { kind: "interface", name: oneLine(node.typeName) };
    }
    if (found.kind === "own" && ts.isTypeAliasDeclaration(found.node)) {
      return { kind: "alias", name: oneLine(node.typeName) };
    }
  }
  return { kind: "other" };
}

/**
 * Whether `ValidationPipe` validates a parameter, from the metatype the compiler writes for its
 * type (the pipe's `toValidate`): a class does, and the globals the facts list do not, which takes
 * in every type the compiler writes as `Object` (an interface, `Record<…>`, `Partial<Dto>`).
 */
function validatesOf(ctx: FileContext, parameter: ts.ParameterDeclaration): Validates {
  const found = ctx.types.metadataTypeOf(parameter);
  if (found.kind === "not-emitted") {
    return {
      kind: "unread",
      reason: "the build does not emit decorator metadata",
      hint: "turn on `emitDecoratorMetadata` and `experimentalDecorators` in tsconfig.json",
    };
  }
  const { type } = found;
  let metatype: string;
  switch (type.kind) {
    case "global":
      metatype = type.name;
      break;
    case "undefined":
      metatype = "undefined";
      break;
    case "unresolved":
      return {
        kind: "unread",
        reason: `the type \`${type.name}\` does not resolve, so the metatype the compiler writes is not known`,
        hint: `make \`${type.name}\` resolve: install its package or fix the import`,
      };
    case "class": {
      // A class of the platform (`Date`, `Buffer`) is neither a native type the docs list nor a
      // DTO class: the docs do not say whether the pipe validates it.
      const declaration =
        type.symbol === undefined ? undefined : ctx.types.declarationOf(type.symbol);
      if (declaration !== undefined && isPlatformDeclaration(declaration.node, declaration.file)) {
        return {
          kind: "unread",
          reason: `the NestJS docs do not say whether it validates a \`${type.name}\``,
          hint: "type the parameter with a DTO class, or check by hand what the pipe does with it",
        };
      }
      return { kind: "validates" };
    }
    default: {
      const unreachable: never = type;
      return unreachable;
    }
  }
  if (!VALIDATION_PIPE_SKIPS.has(metatype)) return { kind: "validates" };
  const stated = documentedFor(DOCUMENTED.validatesClasses, ctx.file);
  if (stated.kind === "unread") {
    return {
      kind: "unread",
      reason: stated.reason,
      hint: stated.hint ?? "install `@nestjs/common`",
    };
  }
  return { kind: "skips", metatype };
}

/** Whether the docs of the NestJS version `file` runs state what `optional: true` gives. */
function optionalDocumented(file: string): DocumentedRead {
  const stated = statedFor(PARSE_OPTIONAL, file);
  return stated.kind === "known"
    ? { kind: "stated" }
    : { kind: "unread", reason: stated.reason, hint: stated.hint ?? "install `@nestjs/common`" };
}

/** Whether the docs of the NestJS version `file` runs name the parse pipe (`PARSE_PIPES`). */
function parsePipeDocumented(name: ParsePipeName, file: string): DocumentedRead {
  const fact = PARSE_PIPES[name];
  const stated = statedFor(
    {
      package: "@nestjs/common",
      what: `what \`${name}\` gives`,
      range: fact.range,
      page: fact.evidence,
      value: true,
    },
    file,
  );
  return stated.kind === "known"
    ? { kind: "stated" }
    : { kind: "unread", reason: stated.reason, hint: stated.hint ?? "install `@nestjs/common`" };
}

/** Which documented behaviours of Nest's pipes hold for the NestJS version `file` runs. */
function documentedOf(file: string): Record<DocumentedKey, DocumentedRead> {
  const read = (key: DocumentedKey): DocumentedRead => {
    const stated = documentedFor(DOCUMENTED[key], file);
    return stated.kind === "known"
      ? { kind: "stated" }
      : {
          kind: "unread",
          reason: stated.reason,
          hint: stated.hint ?? "install `@nestjs/common`",
        };
  };
  return {
    paramsAreStrings: read("paramsAreStrings"),
    transformConverts: read("transformConverts"),
    validatesClasses: read("validatesClasses"),
    customNotValidated: read("customNotValidated"),
    defaultValue: read("defaultValue"),
    paramKey: read("paramKey"),
    forbidsNonWhitelisted: read("forbidsNonWhitelisted"),
  };
}

/** Where a parameter decorator takes its value: one of Nest's, or a `createParamDecorator` of the project. */
function sourceOf(
  types: TypeQueries,
  callee: ts.Node,
  nestName: string | undefined,
): { source: Exclude<Source, "custom"> } | { source: "custom"; reads: CustomReads } | undefined {
  if (nestName !== undefined) {
    const fact = PARAM_DECORATORS[nestName];
    return fact === undefined ? undefined : { source: fact.source };
  }
  const reads = customDecoratorReads(types, callee);
  return reads === undefined ? undefined : { source: "custom", reads };
}

/**
 * The key a parameter decorator reads (`"id"` in `@Param("id")`): a string literal, or an
 * expression whose type is one string literal (a `const`, a string enum member).
 */
function keyOf(types: TypeQueries, argument: ts.Expression | undefined): string | undefined {
  if (argument === undefined) return undefined;
  const written = literalText(argument);
  if (written !== undefined) return written;
  const literals = types.literalsOf(argument);
  if (literals === "not-finite" || literals.length !== 1) return undefined;
  const [only] = literals;
  return typeof only?.value === "string" ? only.value : undefined;
}

const PARAM_SCHEMA = {
  message:
    "not checked: what the parameter's `schema` lets through: stateward does not read schemas",
  hint: "validate the parameter with a parse pipe, or with a DTO class and `ValidationPipe`",
};

/**
 * The pipes of an options object (`@Param("id", { schema, pipes: [ParseIntPipe] })`, NestJS 12,
 * https://docs.nestjs.com/controllers): those `pipes` lists, and a `schema` as a pipe stateward
 * does not read. Undefined when the argument is not an object literal.
 */
function optionPipes(
  ctx: FileContext,
  argument: ts.Expression,
  target: ts.ParameterDeclaration,
): PipeRead[] | undefined {
  const literal = objectLiteral(ctx.types, argument);
  if (literal === undefined) return undefined;
  const location = locationOf(argument, ctx.file);
  return literal.properties.flatMap((property): PipeRead[] => {
    const name =
      ts.isPropertyAssignment(property) && ts.isIdentifier(property.name)
        ? property.name.text
        : undefined;
    if (name === "schema") return [{ kind: "unread", ...PARAM_SCHEMA, location }];
    if (name === "pipes" && ts.isPropertyAssignment(property)) {
      const list = unwrapped(property.initializer);
      if (ts.isArrayLiteralExpression(list)) {
        return list.elements.map((element) => pipeOf(ctx, element, target));
      }
    }
    return [{ ...UNREAD_OPTIONS, kind: "unread", location: locationOf(property, ctx.file) }];
  });
}

const UNREAD_OPTIONS = {
  message: "not checked: an option of the parameter decorator that stateward does not read",
  hint: "write the options as `{ schema }` or `{ pipes: [...] }`",
};

/** A handler parameter, when a Nest parameter decorator (or a custom one) gives its value. */
function paramOf(ctx: FileContext, parameter: ts.ParameterDeclaration): ParamModel | undefined {
  if (!ts.isIdentifier(parameter.name)) return undefined;
  for (const decorator of ts.getDecorators(parameter) ?? []) {
    const call = decoratorCall(decorator);
    const callee = calleeName(call?.expression ?? decorator.expression);
    const name = isFrom(ctx.types, callee, "@nestjs/common", PARAM_NAMES);
    const origin = sourceOf(ctx.types, callee, name);
    if (origin === undefined) continue;
    const args = call?.arguments ?? [];
    const key = origin.source === "custom" ? undefined : keyOf(ctx.types, args[0]);
    const pipeArgs = origin.source === "custom" ? [] : key === undefined ? args : args.slice(1);
    const metadata = metadataOf(ctx.types, parameter);
    const fields = {
      name: parameter.name.text,
      location: locationOf(parameter.name, ctx.file),
      decorator: oneLine(decorator),
      key: key ?? null,
      pipes: pipeArgs.flatMap(
        (argument) => optionPipes(ctx, argument, parameter) ?? [pipeOf(ctx, argument, parameter)],
      ),
      declared: parameter.type === undefined ? "unknown" : oneLine(parameter.type),
      optional: parameter.questionToken !== undefined || ctx.types.canBeUndefined(parameter.name),
      metadata,
      validates: validatesOf(ctx, parameter),
      shape: shapeOf(ctx, parameter, metadata),
      rawResponse: false,
    };
    return { ...fields, ...origin };
  }
  return undefined;
}

const RAW_RESPONSE: ReadonlySet<string> = new Set(["Res", "Response"]);

/** A `@Res()` parameter without `passthrough: true`. */
function isRawResponse(types: TypeQueries, parameter: ts.ParameterDeclaration): boolean {
  return (ts.getDecorators(parameter) ?? []).some((decorator) => {
    const call = decoratorCall(decorator);
    return (
      isFrom(
        types,
        calleeName(call?.expression ?? decorator.expression),
        "@nestjs/common",
        RAW_RESPONSE,
      ) !== undefined && !passesThrough(call)
    );
  });
}

function usedInterceptors(types: TypeQueries, node: ts.HasDecorators): InterceptorRef[] {
  return decoratorsFrom(types, node, "@nestjs/common", USE_INTERCEPTORS).flatMap(({ call }) =>
    (call?.arguments ?? []).map((argument) => interceptorOf(types, argument)),
  );
}

/** The path a decorator gives (`@Controller("users")`, `@Get(":id")`): "" for none, null when unread. */
function pathOf(call: ts.CallExpression | undefined, objectKey: boolean): string | null {
  const first = call?.arguments[0];
  if (first === undefined) return "";
  const text = literalText(first);
  if (text !== undefined) return text;
  if (objectKey && ts.isObjectLiteralExpression(first)) {
    const property = first.properties.find(
      (one): one is ts.PropertyAssignment =>
        ts.isPropertyAssignment(one) && ts.isIdentifier(one.name) && one.name.text === "path",
    );
    if (property === undefined) return "";
    return literalText(property.initializer) ?? null;
  }
  return null;
}

function routeOf(ctx: FileContext, method: ts.MethodDeclaration): RouteModel | undefined {
  const [route] = decoratorsFrom(ctx.types, method, "@nestjs/common", ROUTE_NAMES);
  if (route === undefined) return undefined;
  const decorated = decoratedWith(ctx.types, method, ctx);
  const raw = method.parameters.some((parameter) => isRawResponse(ctx.types, parameter));
  const files = fileInterceptorsOf(ctx, method);
  return {
    method: ROUTE_DECORATORS[route.name]?.method ?? "GET",
    path: pathOf(route.call, false),
    handler: method.name.getText(),
    location: locationOf(method.name, ctx.file),
    pipes: [...usedPipes(ctx, method), ...files.unread],
    multipart: files.multipart,
    params: method.parameters.flatMap((parameter) => {
      const param = paramOf(ctx, parameter);
      return param === undefined ? [] : [{ ...param, rawResponse: raw }];
    }),
    guards: decorated.guards,
    marks: decorated.marks,
    interceptors: usedInterceptors(ctx.types, method),
    userReads: userReadsOf(ctx.types, method),
    userParams: userParamsOf(ctx.types, method),
    httpCode: httpCodeOf(ctx.types, method),
    returnsValue: !raw && returnsValue(ctx.types, method),
  };
}

const CONTROLLER: ReadonlySet<string> = new Set(["Controller"]);

function controllerOf(ctx: FileContext, node: ts.ClassDeclaration): ControllerModel | undefined {
  const [found] = decoratorsFrom(ctx.types, node, "@nestjs/common", CONTROLLER);
  if (found === undefined || node.name === undefined) return undefined;
  const routes = node.members.flatMap((member) =>
    ts.isMethodDeclaration(member) ? (routeOf(ctx, member) ?? []) : [],
  );
  const firstParam = routes.flatMap((route) => route.params)[0];
  const decorated = classDecoratedWith(ctx.types, node, ctx);
  const files = fileInterceptorsOf(ctx, node);
  return {
    name: node.name.text,
    key: classKeyOf(node.name),
    location: locationOf(node.name, ctx.file),
    prefix: pathOf(found.call, true),
    pipes: [...usedPipes(ctx, node), ...files.unread],
    multipart: files.multipart,
    routes,
    guards: decorated.guards,
    marks: decorated.marks,
    unreadMarks: decorated.unread,
    createDecorator: hasCreateDecorator(ctx.file),
    packageMarks: decorated.packaged,
    interceptors: usedInterceptors(ctx.types, node),
    metadataOff: firstParam?.metadata.kind === "not-emitted",
    nestMajor: majorOf(nestVersionOf(ctx.file)),
    documented: documentedOf(ctx.file),
  };
}

/** A class's key: its file and where its name starts. */
function classKeyOf(name: ts.Node): ClassKey {
  return `${name.getSourceFile().fileName}:${String(name.getStart())}`;
}

/** The key of the project class an expression names (`UsersController`), or undefined. */
function classNamed(ctx: FileContext, node: ts.Expression): ClassKey | undefined {
  const found = declaredAs(ctx.types, unwrapped(node));
  return found.kind === "own" && ts.isClassDeclaration(found.node) && found.node.name !== undefined
    ? classKeyOf(found.node.name)
    : undefined;
}

const MODULE: ReadonlySet<string> = new Set(["Module"]);
const ROUTER_MODULE: ReadonlySet<string> = new Set(["RouterModule"]);

const FORWARD_REF: ReadonlySet<string> = new Set(["forwardRef"]);

/** One entry of a module's `imports`: a module of the project, one of a package, or one not read. */
type ImportRead =
  | { kind: "own"; key: ClassKey }
  /** `FeatureModule.forRoot(…)` on a module of the project: what the call returns is not read. */
  | { kind: "dynamic"; key: ClassKey; written: string }
  | { kind: "package" }
  | { kind: "unread" };

/**
 * An entry of `imports`: `UsersModule`, `AuthModule.forRoot(…)` (the class's own `@Module` is loaded),
 * `forwardRef(() => UsersModule)`. A module declared in a package is the package's contract: the
 * graph of the project's modules does not go through it.
 */
function importOf(ctx: FileContext, node: ts.Expression): ImportRead {
  const bare = unwrapped(node);
  if (ts.isCallExpression(bare)) {
    const callee = unwrapped(bare.expression);
    const [first] = bare.arguments;
    if (
      isFrom(ctx.types, calleeName(callee), "@nestjs/common", FORWARD_REF) !== undefined &&
      first !== undefined &&
      ts.isArrowFunction(first) &&
      !ts.isBlock(first.body)
    ) {
      return importOf(ctx, first.body);
    }
    if (!ts.isPropertyAccessExpression(callee)) return { kind: "unread" };
    const owner = importOf(ctx, callee.expression);
    return owner.kind === "own"
      ? { kind: "dynamic", key: owner.key, written: `${oneLine(callee)}(…)` }
      : owner;
  }
  if (!ts.isIdentifier(bare) && !ts.isPropertyAccessExpression(bare)) return { kind: "unread" };
  const symbol = ctx.types.symbolAt(calleeName(bare));
  const declaration = symbol === undefined ? undefined : ctx.types.declarationOf(symbol);
  if (declaration === undefined) return { kind: "unread" };
  if (!ctx.types.isOwnFile(declaration.file)) return { kind: "package" };
  const key = classNamed(ctx, bare);
  return key === undefined ? { kind: "unread" } : { kind: "own", key };
}

/** The elements of an array property of `@Module({ … })`; null when it is not an array literal. */
function moduleElements(
  options: ts.ObjectLiteralExpression,
  name: "controllers" | "imports",
): readonly ts.Expression[] | null {
  const property = options.properties.find((one) => one.name?.getText() === name);
  if (property === undefined) return [];
  if (!ts.isPropertyAssignment(property)) return null;
  const list = unwrapped(property.initializer);
  if (!ts.isArrayLiteralExpression(list)) return null;
  return list.elements.some(ts.isSpreadElement) ? null : list.elements;
}

/** The controllers `@Module({ controllers })` declares; null when one is not read. */
function controllersOf(ctx: FileContext, options: ts.ObjectLiteralExpression): ClassKey[] | null {
  const elements = moduleElements(options, "controllers");
  if (elements === null) return null;
  const keys: ClassKey[] = [];
  for (const element of elements) {
    const named = classNamed(ctx, element);
    if (named === undefined) return null;
    keys.push(named);
  }
  return keys;
}

/** The modules of the project `@Module({ imports })` names; null when one is not read. */
function importsOf(ctx: FileContext, options: ts.ObjectLiteralExpression): ModuleImports | null {
  const elements = moduleElements(options, "imports");
  if (elements === null) return null;
  const imports: ModuleImports = { keys: [], dynamic: [] };
  for (const element of elements) {
    const read = importOf(ctx, element);
    if (read.kind === "unread") return null;
    if (read.kind === "package") continue;
    imports.keys.push(read.key);
    if (read.kind === "dynamic") imports.dynamic.push(read.written);
  }
  return imports;
}

/** `@Module({ controllers: [A, B], imports: [C] })` on a class: what it declares, as read. */
function moduleOf(ctx: FileContext, node: ts.ClassDeclaration): ModuleModel | undefined {
  const [found] = decoratorsFrom(ctx.types, node, "@nestjs/common", MODULE);
  if (found === undefined || node.name === undefined) return undefined;
  const key = classKeyOf(node.name);
  const name = node.name.text;
  const first = found.call?.arguments[0];
  const options = first === undefined ? undefined : objectLiteral(ctx.types, first);
  if (options === undefined) return { key, name, controllers: null, imports: null };
  return { key, name, controllers: controllersOf(ctx, options), imports: importsOf(ctx, options) };
}

/** The module whose `@Module({ … })` decorator holds `node`; null when it is written elsewhere. */
function enclosingModule(ctx: FileContext, node: ts.Node): ClassKey | null {
  const held = providersConstOf(ctx, node);
  if (held !== undefined) return enclosingModule(ctx, held);
  const decorator = ts.findAncestor(node, ts.isDecorator);
  const owner = decorator?.parent;
  if (decorator === undefined || owner === undefined || !ts.isClassDeclaration(owner)) return null;
  if (owner.name === undefined) return null;
  const modules = decoratorsFrom(ctx.types, owner, "@nestjs/common", MODULE);
  return modules.some((one) => one.decorator === decorator) ? classKeyOf(owner.name) : null;
}

/**
 * For a provider written directly in a `const` array of the file (`const providers = [{ … }]`) that
 * the file uses once, as the `providers` of a `@Module` (`@Module({ providers })`): that use. A
 * spread in the array may add providers but cannot remove this one; a second use could.
 */
function providersConstOf(ctx: FileContext, node: ts.Node): ts.Node | undefined {
  const list = node.parent;
  if (!ts.isArrayLiteralExpression(list)) return undefined;
  const declaration = list.parent;
  if (
    !ts.isVariableDeclaration(declaration) ||
    declaration.initializer !== list ||
    !ts.isIdentifier(declaration.name) ||
    !ts.isVariableDeclarationList(declaration.parent) ||
    (declaration.parent.flags & ts.NodeFlags.Const) === 0
  ) {
    return undefined;
  }
  // A top-level `const`: the file's other uses of its name, by text. A shorthand property
  // (`{ providers }`) has the property's symbol, so the name is matched by text; that is exact only
  // when no other declaration in the file has the name.
  const statement = declaration.parent.parent;
  if (!ts.isVariableStatement(statement) || statement.parent !== ctx.sourceFile) return undefined;
  const name = declaration.name;
  const uses: ts.Identifier[] = [];
  const shadows: ts.Identifier[] = [];
  const visit = (current: ts.Node): void => {
    if (ts.isIdentifier(current) && current !== name && current.text === name.text) {
      const parent = current.parent;
      const isKey =
        (ts.isPropertyAccessExpression(parent) && parent.name === current) ||
        (ts.isPropertyAssignment(parent) && parent.name === current) ||
        (ts.isMethodDeclaration(parent) && parent.name === current) ||
        (ts.isPropertyDeclaration(parent) && parent.name === current);
      const declares =
        (ts.isVariableDeclaration(parent) ||
          ts.isParameter(parent) ||
          ts.isBindingElement(parent) ||
          ts.isFunctionDeclaration(parent) ||
          ts.isClassDeclaration(parent) ||
          ts.isImportSpecifier(parent) ||
          ts.isImportClause(parent)) &&
        parent.name === current;
      if (declares) shadows.push(current);
      else if (!isKey) uses.push(current);
    }
    ts.forEachChild(current, visit);
  };
  visit(ctx.sourceFile);
  if (shadows.length > 0) return undefined;
  const [use, ...others] = uses;
  if (use === undefined || others.length > 0) return undefined;
  const property = use.parent;
  const isProviders =
    (ts.isShorthandPropertyAssignment(property) && use.text === "providers") ||
    (ts.isPropertyAssignment(property) &&
      property.initializer === use &&
      ts.isIdentifier(property.name) &&
      property.name.text === "providers");
  return isProviders ? use : undefined;
}

/** `RouterModule.register([...])`: the routes, as read; undefined for any other call. */
function routerOf(ctx: FileContext, call: ts.CallExpression): RouterRegistration | undefined {
  const callee = call.expression;
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== "register") return undefined;
  if (
    isFrom(ctx.types, calleeName(callee.expression), "@nestjs/core", ROUTER_MODULE) === undefined
  ) {
    return undefined;
  }
  const unread: RouterRegistration = {
    kind: "unread",
    written: oneLine(call),
    location: locationOf(call, ctx.file),
  };
  const first = call.arguments[0];
  if (first === undefined) return unread;
  const routes = routerRoutes(ctx, first);
  return routes === undefined ? unread : { kind: "read", routes };
}

/** An array of `RouterModule` routes: `{ path, module, children }` objects, or module classes. */
function routerRoutes(ctx: FileContext, node: ts.Expression): RouterRoute[] | undefined {
  const bare = unwrapped(node);
  const list = ts.isArrayLiteralExpression(bare) ? bare : constValue(ctx.types, bare);
  if (list === undefined || !ts.isArrayLiteralExpression(list)) return undefined;
  const routes: RouterRoute[] = [];
  for (const element of list.elements) {
    if (ts.isSpreadElement(element)) return undefined;
    const module = classNamed(ctx, element);
    if (module !== undefined) {
      routes.push({ path: "", module, children: [] });
      continue;
    }
    const object = unwrapped(element);
    if (!ts.isObjectLiteralExpression(object)) return undefined;
    let path: string | undefined = "";
    let moduleKey: ClassKey | null = null;
    let children: RouterRoute[] = [];
    for (const property of object.properties) {
      if (!ts.isPropertyAssignment(property)) return undefined;
      const name = property.name.getText();
      if (name === "path") path = literalText(property.initializer);
      else if (name === "module") {
        const found = classNamed(ctx, property.initializer);
        if (found === undefined) return undefined;
        moduleKey = found;
      } else if (name === "children") {
        const read = routerRoutes(ctx, property.initializer);
        if (read === undefined) return undefined;
        children = read;
      }
    }
    if (path === undefined) return undefined;
    routes.push({ path, module: moduleKey, children });
  }
  return routes;
}

/** The Nest major, or null when the version is not known. */
/** Whether the file's project runs a NestJS with `Reflector.createDecorator`; false when not known. */
function hasCreateDecorator(file: string): boolean {
  const found = versioned(CREATE_DECORATOR, file);
  return found.kind === "known" && found.value;
}

function majorOf(version: NestVersion): number | null {
  return version.kind === "known" ? version.major : null;
}

/** Whether a call sits under a condition or a loop inside `body` (it may not run). */
function isConditional(node: ts.Node, body: ts.Node): boolean {
  for (let at = node.parent; at !== body; at = at.parent) {
    if (
      ts.isIfStatement(at) ||
      ts.isConditionalExpression(at) ||
      ts.isSwitchStatement(at) ||
      ts.isIterationStatement(at, false) ||
      ts.isTryStatement(at) ||
      (ts.isBinaryExpression(at) &&
        (at.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
          at.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
          at.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken))
    ) {
      return true;
    }
  }
  return false;
}

/** What the setup says of shutdown hooks; a place it cannot read stops it from deciding. */
type ShutdownSetup = {
  enabled: boolean;
  /** `enableShutdownHooks()` under a condition. */
  conditional: Location | null;
  /** The app passed to a function stateward does not read: what it is, and where. */
  unfollowed: { written: string; location: Location } | null;
};

type AppSetup = {
  pipes: PipeRead[];
  guards: GuardRef[];
  interceptors: InterceptorRef[];
  prefix: string | null;
  prefixUnread: boolean;
  unread: Unread[];
  shutdown: ShutdownSetup;
};

/**
 * The calls on the app in a function body: `app.useGlobalPipes(…)`, `app.setGlobalPrefix(…)`, and,
 * one project function deep, the same calls in a function the app is passed to (`setupApp(app)`).
 */
function readSetup(
  ctx: FileContext,
  body: ts.Node,
  isApp: (node: ts.Expression) => boolean,
  depth: number,
  setup: AppSetup,
): void {
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isPropertyAccessExpression(callee) && isApp(callee.expression)) {
        readAppCall(ctx, node, callee.name.text, isConditional(node, body), setup);
      } else if (depth === 0) {
        followSetupFunction(ctx, node, isApp, setup);
      } else if (node.arguments.some(isApp)) {
        noteUnfollowed(ctx, node, setup);
      }
    }
    if (!ts.isFunctionLike(node) || node === body) ts.forEachChild(node, visit);
  };
  ts.forEachChild(body, visit);
}

function readAppCall(
  ctx: FileContext,
  call: ts.CallExpression,
  method: string,
  conditional: boolean,
  setup: AppSetup,
): void {
  const file = call.getSourceFile().fileName;
  if (method === "useGlobalPipes") {
    if (conditional) {
      setup.unread.push({
        message: "not checked: whether `useGlobalPipes` runs: it is called under a condition",
        hint: "call `useGlobalPipes` in every case, in the function that creates the app",
        location: locationOf(call, file),
      });
    }
    setup.pipes.push(...call.arguments.map((argument) => globalPipe(pipeOf(ctx, argument))));
  }
  if (method === "useGlobalGuards") {
    setup.guards.push(...call.arguments.map((argument) => guardOf(ctx.types, argument, ctx)));
  }
  if (method === "useGlobalInterceptors") {
    setup.interceptors.push(
      ...call.arguments.map((argument) => interceptorOf(ctx.types, argument)),
    );
  }
  if (method === "enableShutdownHooks") {
    if (conditional) setup.shutdown.conditional ??= locationOf(call, file);
    else setup.shutdown.enabled = true;
  }
  if (method === "setGlobalPrefix") {
    const prefix = literalText(call.arguments[0]);
    if (prefix === undefined || conditional) setup.prefixUnread = true;
    else setup.prefix = prefix;
  }
}

/** `setupApp(app)`: a project function the app is passed to, read one level deep. */
function followSetupFunction(
  ctx: FileContext,
  call: ts.CallExpression,
  isApp: (node: ts.Expression) => boolean,
  setup: AppSetup,
): void {
  const index = call.arguments.findIndex((argument) => isApp(argument));
  if (index === -1) return;
  const found = declaredAs(ctx.types, calleeName(call.expression));
  if (found.kind !== "own") {
    noteUnfollowed(ctx, call, setup);
    return;
  }
  const fn =
    ts.isVariableDeclaration(found.node) && found.node.initializer !== undefined
      ? unwrapped(found.node.initializer)
      : found.node;
  const parameter =
    ts.isFunctionLike(fn) && "body" in fn && fn.body !== undefined
      ? fn.parameters[index]
      : undefined;
  if (
    parameter === undefined ||
    !ts.isIdentifier(parameter.name) ||
    !ts.isFunctionLike(fn) ||
    !("body" in fn) ||
    fn.body === undefined
  ) {
    noteUnfollowed(ctx, call, setup);
    return;
  }
  const name = parameter.name.text;
  const isParameter = (node: ts.Expression): boolean => {
    const bare = unwrapped(node);
    if (!ts.isIdentifier(bare) || bare.text !== name) return false;
    const declared = declaredAs(ctx.types, bare);
    return declared.kind === "own" && declared.node === parameter;
  };
  readSetup(ctx, fn.body, isParameter, 1, setup);
}

/** The app passed to a function stateward does not read (a package's aside): noted once. */
function noteUnfollowed(ctx: FileContext, call: ts.CallExpression, setup: AppSetup): void {
  if (originOf(ctx.types, calleeName(call.expression)).kind === "package") return;
  setup.shutdown.unfollowed ??= {
    written: oneLine(call.expression),
    location: locationOf(call, call.getSourceFile().fileName),
  };
}

const NEST_FACTORY: ReadonlySet<string> = new Set(["NestFactory"]);

/** A `NestFactory` call that makes an app: the method's name, and whether its app serves HTTP. */
type Factory = { name: string; serves: "http" | "not-http" | Unread };

/**
 * `NestFactory.create(…)`, `NestFactory.createMicroservice(…)`: what the method makes, by the type
 * its declaration returns (`Promise<T extends INestApplication>`, `Promise<INestMicroservice>`);
 * undefined for a method that returns no app.
 */
function factoryOf(ctx: FileContext, call: ts.CallExpression): Factory | undefined {
  const callee = call.expression;
  if (!ts.isPropertyAccessExpression(callee)) return undefined;
  if (
    isFrom(ctx.types, calleeName(callee.expression), "@nestjs/core", NEST_FACTORY) === undefined
  ) {
    return undefined;
  }
  const origin = originOf(ctx.types, callee.name);
  if (origin.kind !== "package") return undefined;
  const { declaration } = origin;
  const returned =
    ts.isMethodDeclaration(declaration) || ts.isMethodSignature(declaration)
      ? declaration.type
      : undefined;
  if (returned === undefined) return undefined;
  // The type itself, and each type it is given (`T` in `Promise<T>`).
  const parts = [
    returned,
    ...(ts.isTypeReferenceNode(returned) ? (returned.typeArguments ?? []) : []),
  ];
  const makes = (names: ReadonlySet<string>): boolean =>
    parts.some((part) => ctx.types.genericBaseOf(part, "@nestjs/common", names) !== undefined);
  const name = callee.name.text;
  if (makes(APP_TYPES.http)) return { name, serves: "http" };
  if (!makes(APP_TYPES.notHttp)) return undefined;
  const stated = statedFor(APP_TYPES.notHttpStated, ctx.file);
  return stated.kind === "known"
    ? { name, serves: "not-http" }
    : {
        name,
        serves: {
          message: `not checked: whether the app of \`NestFactory.${name}\` serves HTTP: ${stated.reason}`,
          hint: stated.hint ?? "install `@nestjs/common`",
          location: locationOf(call, ctx.file),
        },
      };
}

/** `const app = await NestFactory.create(AppModule)`: the variable that holds the app. */
function heldIn(call: ts.CallExpression): ts.VariableDeclaration | undefined {
  let at: ts.Node = call.parent;
  while (ts.isAwaitExpression(at) || ts.isParenthesizedExpression(at) || ts.isAsExpression(at)) {
    at = at.parent;
  }
  return ts.isVariableDeclaration(at) && ts.isIdentifier(at.name) ? at : undefined;
}

/** The app's variable, the function body it lives in, and what the setup there does to it. */
function setupOf(
  ctx: FileContext,
  variable: ts.VariableDeclaration,
): { scope: ts.Node; isApp: (node: ts.Expression) => boolean; setup: AppSetup } {
  const body = ts.findAncestor(variable, ts.isFunctionLike);
  const scope =
    body !== undefined && "body" in body && body.body !== undefined ? body.body : ctx.sourceFile;
  const name = variable.name.getText();
  const isApp = (node: ts.Expression): boolean => {
    const bare = unwrapped(node);
    if (!ts.isIdentifier(bare) || bare.text !== name) return false;
    const declared = declaredAs(ctx.types, bare);
    return declared.kind === "own" && declared.node === variable;
  };
  const setup: AppSetup = {
    pipes: [],
    guards: [],
    interceptors: [],
    prefix: null,
    prefixUnread: false,
    unread: [],
    shutdown: { enabled: false, conditional: null, unfollowed: null },
  };
  readSetup(ctx, scope, isApp, 0, setup);
  return { scope, isApp, setup };
}

/** The module class `NestFactory.create(AppModule)` is given, when it is a class of the project. */
function rootOf(ctx: FileContext, call: ts.CallExpression): ClassKey | null {
  const [first] = call.arguments;
  return first === undefined ? null : (classNamed(ctx, first) ?? null);
}

function appOf(
  ctx: FileContext,
  call: ts.CallExpression,
): { app: AppModel | null; unread: readonly Unread[] } | undefined {
  const factory = factoryOf(ctx, call);
  if (factory === undefined || factory.serves === "not-http") return undefined;
  if (factory.serves !== "http") return { app: null, unread: [factory.serves] };
  const variable = heldIn(call);
  if (variable === undefined) return undefined;
  const { scope, isApp, setup } = setupOf(ctx, variable);
  if (!servesHttp(ctx, call, scope, isApp)) return undefined;
  const version = nestVersionOf(ctx.file);
  const app: AppModel = {
    location: locationOf(call, ctx.file),
    fileName: path.basename(ctx.file),
    root: rootOf(ctx, call),
    pipes: setup.pipes,
    guards: setup.guards,
    interceptors: setup.interceptors,
    prefix: setup.prefix,
    prefixUnread: setup.prefixUnread,
    nestMajor: majorOf(version),
    nestVersionFrom: version.kind === "known" ? version.from : null,
  };
  return { app, unread: setup.unread };
}

/** `{ preview: true }` among the options of `NestFactory.create(…)`: no provider runs. */
function isPreview(ctx: FileContext, call: ts.CallExpression): boolean {
  return call.arguments.slice(1).some((argument) => {
    const options = objectLiteral(ctx.types, argument);
    const preview = options?.properties.find(
      (one): one is ts.PropertyAssignment =>
        ts.isPropertyAssignment(one) && ts.isIdentifier(one.name) && one.name.text === "preview",
    );
    return preview !== undefined && booleanOf(preview.initializer) === true;
  });
}

/** The only calls an app that serves nothing makes: it reads providers, then closes. */
const NOT_SERVING: readonly string[] = ["get", "close"];

/**
 * Whether an app may serve its routes. An app created with `{ preview: true }`, or used only to
 * read providers and close (`app.get(…)`, `app.close()`: a config reader, a seed runner) serves
 * nothing, and its setup is not the routes' setup. Any other use, in a callback too
 * (`.then(() => app.listen(3000))`), keeps the app.
 */
function servesHttp(
  ctx: FileContext,
  call: ts.CallExpression,
  scope: ts.Node,
  isApp: (node: ts.Expression) => boolean,
): boolean {
  if (isPreview(ctx, call)) return false;
  const declaration = heldIn(call);
  const other = findInScope(scope, (node) => {
    if (!ts.isIdentifier(node) || node === declaration?.name || !isApp(node)) return false;
    let outer: ts.Node = node;
    while (ts.isParenthesizedExpression(outer.parent)) outer = outer.parent;
    const access = outer.parent;
    return !(
      ts.isPropertyAccessExpression(access) &&
      access.expression === outer &&
      NOT_SERVING.some((method) => isAppMethod(ctx.types, access.name, method)) &&
      ts.isCallExpression(access.parent) &&
      access.parent.expression === access
    );
  });
  return other !== undefined;
}

/** `return app`, or an arrow function that returns it, anywhere in `scope`. */
function appReturned(scope: ts.Node, isApp: (node: ts.Expression) => boolean): ts.Node | undefined {
  return findInScope(
    scope,
    (node) =>
      (ts.isReturnStatement(node) && node.expression !== undefined && isApp(node.expression)) ||
      (ts.isArrowFunction(node) && !ts.isBlock(node.body) && isApp(node.body)),
  );
}

/** Whether `node` (a call's callee or a `return`) closes or hands on the app, anywhere in `scope`. */
function findInScope(scope: ts.Node, test: (node: ts.Node) => boolean): ts.Node | undefined {
  let found: ts.Node | undefined;
  const visit = (node: ts.Node): void => {
    if (found !== undefined) return;
    if (test(node)) found = node;
    else ts.forEachChild(node, visit);
  };
  ts.forEachChild(scope, visit);
  return found;
}

const SHUTDOWN_UNREAD = "not checked: whether the app calls `enableShutdownHooks()`";
const SHUTDOWN_HINT = (name: string): string =>
  `call \`${name}.enableShutdownHooks()\` in the function that creates the app`;

/** Whether one `NestFactory.create…` call's app runs its shutdown hooks on a signal. */
function shutdownOf(ctx: FileContext, call: ts.CallExpression): AppShutdown | undefined {
  const factory = factoryOf(ctx, call)?.name;
  if (factory === undefined) return undefined;
  const location = locationOf(call, ctx.file);
  const variable = heldIn(call);
  if (variable === undefined) {
    return {
      location,
      factory,
      variable: null,
      hooks: {
        kind: "unread",
        message: `${SHUTDOWN_UNREAD}: the result of \`NestFactory.${factory}\` is not held in a variable`,
        hint: `hold the app in a variable, \`const app = await NestFactory.${factory}(…)\`, and call \`app.enableShutdownHooks()\``,
        location,
      },
    };
  }
  const name = variable.name.getText();
  const { scope, isApp, setup } = setupOf(ctx, variable);
  // `app.close()` on a signal, written by the project, runs the same hooks.
  const closed = findInScope(
    scope,
    (node) =>
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      isAppMethod(ctx.types, node.expression.name, "close") &&
      isApp(node.expression.expression),
  );
  if (isPreview(ctx, call)) return undefined;
  const returned = appReturned(scope, isApp);
  const { shutdown } = setup;
  const hooks: AppShutdown["hooks"] =
    shutdown.enabled || closed !== undefined
      ? { kind: "enabled" }
      : shutdown.conditional !== null
        ? {
            kind: "unread",
            message:
              "not checked: whether `enableShutdownHooks()` runs: it is called under a condition",
            hint: "call `enableShutdownHooks()` in every case, in the function that creates the app",
            location: shutdown.conditional,
          }
        : shutdown.unfollowed !== null
          ? {
              kind: "unread",
              message: `${SHUTDOWN_UNREAD}: the app is passed to \`${shutdown.unfollowed.written}\`, which stateward does not read`,
              hint: SHUTDOWN_HINT(name),
              location: shutdown.unfollowed.location,
            }
          : returned !== undefined
            ? {
                kind: "unread",
                message: `${SHUTDOWN_UNREAD}: the function that creates the app returns it`,
                hint: SHUTDOWN_HINT(name),
                location: locationOf(returned, ctx.file),
              }
            : { kind: "not-enabled" };
  return { location, factory, variable: name, hooks };
}

const APP_PROVIDERS: ReadonlySet<string> = new Set(["APP_PIPE", "APP_GUARD", "APP_INTERCEPTOR"]);

type AppProvider =
  | { kind: "pipe"; pipe: PipeRead }
  | { kind: "guard"; guard: GuardRef }
  | { kind: "interceptor"; interceptor: InterceptorRef };

/** `{ provide: APP_GUARD, useClass: JwtAuthGuard }` and the other `APP_*` providers, read. */
function appProviderOf(
  ctx: FileContext,
  node: ts.ObjectLiteralExpression,
): AppProvider | undefined {
  const property = (name: string): ts.PropertyAssignment | undefined =>
    node.properties.find(
      (one): one is ts.PropertyAssignment =>
        ts.isPropertyAssignment(one) && ts.isIdentifier(one.name) && one.name.text === name,
    );
  const provide = property("provide");
  if (provide === undefined) return undefined;
  const token = unwrapped(provide.initializer);
  const kind = isFrom(ctx.types, calleeName(token), "@nestjs/core", APP_PROVIDERS);
  if (kind === undefined) return undefined;
  if (kind === "APP_GUARD" || kind === "APP_INTERCEPTOR") {
    const value = property("useClass") ?? property("useValue") ?? property("useExisting");
    if (kind === "APP_INTERCEPTOR") {
      return {
        kind: "interceptor",
        interceptor:
          value === undefined ? { kind: "other" } : interceptorOf(ctx.types, value.initializer),
      };
    }
    return {
      kind: "guard",
      guard:
        value === undefined
          ? {
              kind: "unread",
              written: oneLine(node),
              location: locationOf(node, ctx.file),
              reason: null,
            }
          : guardOf(ctx.types, value.initializer, ctx),
    };
  }
  return { kind: "pipe", pipe: appPipeOf(ctx, node, property) };
}

/** `{ provide: APP_PIPE, useValue: new ValidationPipe(…) }` and its forms, read. */
function appPipeOf(
  ctx: FileContext,
  node: ts.ObjectLiteralExpression,
  property: (name: string) => ts.PropertyAssignment | undefined,
): PipeRead {
  const value = property("useValue") ?? property("useClass");
  if (value === undefined) {
    return {
      kind: "unread",
      message:
        "not checked: which pipe the `APP_PIPE` provider gives: it uses neither `useValue` nor `useClass`",
      hint: "give the pipe with `useValue: new ValidationPipe({ … })` or `useClass`",
      location: locationOf(node, ctx.file),
    };
  }
  return globalPipe(pipeOf(ctx, value.initializer));
}

/** A global pipe: a project pipe class there is read as far as its own parameters only. */
function globalPipe(pipe: PipeRead): PipeRead {
  if (pipe.kind !== "custom") return pipe;
  return {
    kind: "unread",
    message: `not checked: what the global pipe \`${pipe.name}\` does to each parameter`,
    hint: `apply \`${pipe.name}\` to the parameters it is for, so stateward reads what its \`transform\` returns`,
    location: pipe.location,
  };
}

/**
 * Each file's model, by the file's queries: every rule of the pack summarizes a file with the same
 * model, and core makes one `TypeQueries` per file and run, so the file is read once per run.
 */
const read = new WeakMap<TypeQueries, FileModel | null>();

/** One file's part of the route model. */
export function readFile(ctx: FileContext): FileModel | undefined {
  const known = read.get(ctx.types);
  if (known !== undefined) return known ?? undefined;
  const model = readModel(ctx);
  read.set(ctx.types, model ?? null);
  return model;
}

/**
 * The config's `authenticates` lines that apply to no guard: a module or a name that does not
 * resolve in the project's types, or a table left out for the version the project runs.
 */
function unloadedAuthLines(ctx: FileContext): UnloadedLine[] {
  const lines: UnloadedLine[] = [];
  const written = (module: string, name: string, says: boolean): string =>
    `"${module}": { ${name}: { authenticates: ${String(says)} } }`;
  for (const [module, functions] of Object.entries(ctx.facts)) {
    for (const [name, fact] of Object.entries(functions)) {
      if (fact.authenticates === undefined) continue;
      const target = ctx.types.factTarget(module, name);
      if (target.kind === "found") continue;
      lines.push(
        target.kind === "no-module"
          ? {
              line: written(module, name, fact.authenticates),
              reason: `\`${module}\` has no types in the project`,
              hint: `install \`${module}\` in the project, with its types`,
            }
          : {
              line: written(module, name, fact.authenticates),
              reason: `\`${module}\` exports no \`${name}\``,
              hint: `name the guard as \`${module}\` exports it`,
            },
      );
    }
  }
  for (const table of ctx.withheldFacts) {
    if (table.source !== "config") continue;
    for (const [name, fact] of Object.entries(table.functions)) {
      if (fact.authenticates === undefined) continue;
      lines.push({
        line: written(table.package, name, fact.authenticates),
        reason: table.reason,
        hint: table.hint,
      });
    }
  }
  return lines;
}

function readModel(ctx: FileContext): FileModel | undefined {
  const model: FileModel = {
    apps: [],
    appPipes: [],
    appGuards: [],
    appInterceptors: [],
    providers: [],
    tokens: [],
    config: emptyConfig(),
    controllers: [],
    shutdownClasses: [],
    shutdowns: [],
    strategies: [],
    markedGuards: [],
    passportProperties: [],
    unloadedAuthLines: unloadedAuthLines(ctx),
    userMiddleware: [],
    unread: [],
    modules: [],
    routers: [],
  };
  // A file that imports nothing from the packages the pack reads holds no route, provider or DTO
  // of theirs: only its `process.env` reads are collected.
  const reads = importsNest(ctx.types, ctx.sourceFile);
  const envOnly = (node: ts.Node): void => {
    const env = envReadOf(ctx.types, node);
    if (env !== undefined) model.config.envReads.push(env);
    ts.forEachChild(node, envOnly);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isClassDeclaration(node)) {
      const controller = controllerOf(ctx, node);
      if (controller !== undefined) model.controllers.push(controller);
      const provider = providerOf(ctx.types, node);
      if (provider !== undefined) model.providers.push(provider);
      const shutdown = shutdownClassOf(ctx.types, node, provider !== undefined);
      if (shutdown !== undefined) model.shutdownClasses.push(shutdown);
      const strategy = strategyOf(ctx.types, node);
      if (strategy !== undefined) model.strategies.push(strategy);
      const middleware = userMiddlewareOf(node);
      if (middleware !== undefined) model.userMiddleware.push(middleware);
      const marked = markedGuardOf(ctx.types, node);
      if (marked !== undefined) model.markedGuards.push(marked);
      const module = moduleOf(ctx, node);
      if (module !== undefined) model.modules.push(module);
    }
    if (ts.isCallExpression(node)) {
      const shutdown = shutdownOf(ctx, node);
      if (shutdown !== undefined) model.shutdowns.push(shutdown);
      const found = appOf(ctx, node);
      if (found !== undefined) {
        if (found.app !== null) model.apps.push(found.app);
        model.unread.push(...found.unread);
      }
      readForRoot(ctx.types, node, model.config);
      const router = routerOf(ctx, node);
      if (router !== undefined) model.routers.push(router);
      const property = passportPropertyOf(ctx.types, node);
      if (property !== undefined) model.passportProperties.push(property);
      const read = configReadOf(ctx.types, node);
      if (read !== undefined) model.config.reads.push(read);
    }
    const env = envReadOf(ctx.types, node);
    if (env !== undefined) model.config.envReads.push(env);
    if (ts.isObjectLiteralExpression(node)) {
      const provider = appProviderOf(ctx, node);
      if (provider?.kind === "pipe") model.appPipes.push(provider.pipe);
      if (provider?.kind === "guard") {
        model.appGuards.push({ guard: provider.guard, module: enclosingModule(ctx, node) });
      }
      if (provider?.kind === "interceptor") model.appInterceptors.push(provider.interceptor);
      const token = tokenProviderOf(ctx.types, node);
      if (token !== undefined) model.tokens.push(token);
    }
    ts.forEachChild(node, visit);
  };
  if (reads) visit(ctx.sourceFile);
  else envOnly(ctx.sourceFile);
  const { config } = model;
  const empty =
    model.apps.length +
      model.appPipes.length +
      model.appGuards.length +
      model.appInterceptors.length +
      model.providers.length +
      model.tokens.length +
      config.validated.length +
      config.joi.length +
      config.reads.length +
      config.unread.length +
      model.controllers.length +
      model.shutdownClasses.length +
      model.shutdowns.length +
      model.strategies.length +
      model.markedGuards.length +
      model.passportProperties.length +
      model.userMiddleware.length +
      model.modules.length +
      model.routers.length +
      config.envReads.length +
      model.unread.length ===
    0;
  return empty ? undefined : model;
}
