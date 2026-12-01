// The data sources of a project, as a model: one driver per data source, the entities each one
// lists, and its `invalidWhereValuesBehavior`. Each file's sources are read into its summary (JSON);
// a project rule maps an entity to the sources that may hold it, and judges a query by its own
// source's driver. A source whose part is not read makes that part "not checked", never a guess.
import ts from "@stateward/core/typescript";
import type { FileContext, Location } from "@stateward/core";
import { DATA_SOURCE_CLASSES, DATA_SOURCE_FUNCTIONS, DRIVERS } from "./facts.js";
import type { DriverFact, WhereSetting } from "./facts.js";
import {
  calleeName,
  declaredAs,
  isTypeorm,
  literalText,
  locationOf,
  objectLiteralOf,
  propertyOf,
  unwrapped,
} from "./typeorm.js";

/**
 * An entity registered to a connection by name: `TypeOrmModule.forFeature([Log], "logs")` or
 * `@InjectRepository(Log, "logs")` of `@nestjs/typeorm`.
 */
export type Feature = { entity: string; connection: string };

/** The project's data sources and the entities registered to them by name. */
export type SourceModel = { sources: readonly SourceRead[]; features: readonly Feature[] };

/** The model of every file's summary. */
export function modelOf(
  summaries: Iterable<{ sources: readonly SourceRead[]; features: readonly Feature[] }>,
): SourceModel {
  const all = [...summaries];
  return {
    sources: all.flatMap((summary) => summary.sources),
    features: all.flatMap((summary) => summary.features),
  };
}

/** What a part of a data source's options says, or why it is not read. */
export type Read<T> = { kind: "read"; value: T } | { kind: "unread"; why: string };

export type SourceRead = {
  location: Location;
  /** How a message names it: `new DataSource(…)`, `TypeOrmModule.forRoot(…)`. */
  written: string;
  /** Its connection name: the `name` option, `default` when absent; null when not a literal. */
  name: string | null;
  /** The `type` of its options: `postgres`. */
  driver: Read<string>;
  /** The entity classes its `entities` lists, by symbol id. */
  entities: Read<string[]>;
  /** Its `entities` names paths or patterns (`dist/entities/*.js`): no class is mapped to it. */
  globs: boolean;
  /** Its `invalidWhereValuesBehavior`, each setting as written (null when absent). */
  where: Read<{ undefined: string | null; null: string | null }>;
  /** Its options name `migrations`. */
  migrations: boolean;
};

const NOT_LITERAL = "its options are not an object literal";

function unread<T>(why: string): Read<T> {
  return { kind: "unread", why };
}

/** The `@nestjs/typeorm` method a call is: `forRoot` or `forRootAsync`. */
function nestMethod(ctx: FileContext, call: ts.CallExpression): string | undefined {
  const callee = call.expression;
  if (!ts.isPropertyAccessExpression(callee)) return undefined;
  const name = callee.name.text;
  if (name !== "forRoot" && name !== "forRootAsync") return undefined;
  const symbol = ctx.types.symbolAt(callee.name);
  const declaration = symbol === undefined ? undefined : ctx.types.declarationOf(symbol);
  return declaration !== undefined && ctx.types.packageOf(declaration.file) === "@nestjs/typeorm"
    ? name
    : undefined;
}

/** The object a `useFactory` returns, when it returns one object literal. */
function factoryOptions(
  ctx: FileContext,
  options: ts.ObjectLiteralExpression,
): ts.ObjectLiteralExpression | undefined {
  const factory = propertyOf(options, "useFactory");
  if (factory === undefined) return undefined;
  const fn = unwrapped(factory.initializer);
  if (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn)) return undefined;
  if (!ts.isBlock(fn.body)) return objectLiteralOf(ctx.types, fn.body);
  const returned: ts.Expression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node) && node.expression !== undefined) returned.push(node.expression);
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(fn.body, visit);
  const [only] = returned;
  return only === undefined || returned.length > 1 ? undefined : objectLiteralOf(ctx.types, only);
}

function readDriver(options: ts.ObjectLiteralExpression): Read<string> {
  const type = propertyOf(options, "type");
  if (type === undefined) {
    return options.properties.every((p) => ts.isPropertyAssignment(p))
      ? unread("the data source gives no `type`")
      : unread("the options of the data source are spread");
  }
  const text = literalText(unwrapped(type.initializer));
  return text === undefined
    ? unread("the `type` of the data source is not a string literal")
    : { kind: "read", value: text };
}

function readEntities(ctx: FileContext, options: ts.ObjectLiteralExpression): Read<string[]> {
  const entities = propertyOf(options, "entities");
  if (entities === undefined) return unread("its options list no `entities`");
  const list = unwrapped(entities.initializer);
  if (!ts.isArrayLiteralExpression(list)) return unread("its `entities` is not an array literal");
  const ids: string[] = [];
  for (const element of list.elements) {
    const bare = unwrapped(element);
    const declared = ts.isIdentifier(bare) ? declaredAs(ctx.types, bare) : undefined;
    if (declared?.kind !== "own" || !ts.isClassDeclaration(declared.node)) {
      return unread("its `entities` lists something other than classes (a path or a pattern)");
    }
    ids.push(declared.id);
  }
  return { kind: "read", value: ids };
}

function readWhere(ctx: FileContext, options: ts.ObjectLiteralExpression): SourceRead["where"] {
  const behavior = propertyOf(options, "invalidWhereValuesBehavior");
  if (behavior === undefined) {
    return options.properties.every((p) => ts.isPropertyAssignment(p))
      ? { kind: "read", value: { undefined: null, null: null } }
      : unread("its options are spread");
  }
  const object = objectLiteralOf(ctx.types, behavior.initializer);
  if (object === undefined)
    return unread("its `invalidWhereValuesBehavior` is not an object literal");
  const setting = (name: string): Read<string | null> => {
    const property = propertyOf(object, name);
    if (property === undefined) return { kind: "read", value: null };
    const text = literalText(unwrapped(property.initializer));
    return text === undefined ? unread("not a string literal") : { kind: "read", value: text };
  };
  const undefinedSetting = setting("undefined");
  const nullSetting = setting("null");
  if (undefinedSetting.kind === "unread" || nullSetting.kind === "unread") {
    return unread("a setting of its `invalidWhereValuesBehavior` is not a string literal");
  }
  return { kind: "read", value: { undefined: undefinedSetting.value, null: nullSetting.value } };
}

/** The connection name an options object gives: its `name`, `default` when absent. */
function nameOf(options: ts.ObjectLiteralExpression | undefined): string | null {
  const name = options === undefined ? undefined : propertyOf(options, "name");
  if (name === undefined) return "default";
  return literalText(unwrapped(name.initializer)) ?? null;
}

/** Whether `entities` lists a path or a pattern: a string, a template or a `+` of them. */
function listsGlobs(options: ts.ObjectLiteralExpression): boolean {
  const entities = propertyOf(options, "entities");
  if (entities === undefined) return false;
  let found = false;
  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteral(node) ||
      ts.isTemplateExpression(node) ||
      ts.isNoSubstitutionTemplateLiteral(node)
    ) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(entities.initializer);
  return found;
}

function readOptions(
  ctx: FileContext,
  node: ts.Node,
  written: string,
  options: ts.ObjectLiteralExpression | undefined,
  name: string | null = nameOf(options),
): SourceRead {
  const location = locationOf(node, ctx.file);
  if (options === undefined) {
    return {
      location,
      written,
      name,
      globs: false,
      driver: unread("the options of the data source are not an object literal"),
      entities: unread(NOT_LITERAL),
      where: unread(NOT_LITERAL),
      migrations: false,
    };
  }
  return {
    location,
    written,
    name,
    globs: listsGlobs(options),
    driver: readDriver(options),
    entities: readEntities(ctx, options),
    where: readWhere(ctx, options),
    migrations: propertyOf(options, "migrations") !== undefined,
  };
}

/**
 * The data sources a file creates: `new DataSource(…)`, `new Connection(…)` and
 * `createConnection(…)` of TypeORM, and `TypeOrmModule.forRoot(…)` and `forRootAsync({ useFactory })`
 * of `@nestjs/typeorm`.
 */
export function sourcesIn(ctx: FileContext): SourceRead[] {
  const sources: SourceRead[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isNewExpression(node) &&
      isTypeorm(ctx.types, calleeName(node.expression), DATA_SOURCE_CLASSES)
    ) {
      const [argument] = node.arguments ?? [];
      const options = argument === undefined ? undefined : objectLiteralOf(ctx.types, argument);
      sources.push(readOptions(ctx, node, "new DataSource(…)", options));
    } else if (ts.isCallExpression(node)) {
      const nest = nestMethod(ctx, node);
      const [argument] = node.arguments;
      const object = argument === undefined ? undefined : objectLiteralOf(ctx.types, argument);
      if (nest === "forRoot") {
        sources.push(readOptions(ctx, node, "TypeOrmModule.forRoot(…)", object));
      } else if (nest === "forRootAsync") {
        // The connection name is on the async options, the rest in what the factory returns.
        const options = object === undefined ? undefined : factoryOptions(ctx, object);
        const name = object === undefined ? null : nameOf(object);
        sources.push(readOptions(ctx, node, "TypeOrmModule.forRootAsync(…)", options, name));
      } else if (isTypeorm(ctx.types, calleeName(node.expression), DATA_SOURCE_FUNCTIONS)) {
        sources.push(readOptions(ctx, node, "createConnection(…)", object));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ctx.sourceFile);
  return sources;
}

/** The entity class an argument names, by symbol id: `Log` in `forFeature([Log])`. */
function classId(ctx: FileContext, node: ts.Expression): string | undefined {
  const bare = unwrapped(node);
  if (!ts.isIdentifier(bare)) return undefined;
  const declared = declaredAs(ctx.types, bare);
  return declared.kind === "own" && ts.isClassDeclaration(declared.node) ? declared.id : undefined;
}

/** Whether a node names an export of `@nestjs/typeorm` called `name`. */
function isNest(ctx: FileContext, node: ts.Node, name: string): boolean {
  const symbol = ctx.types.symbolAt(node);
  if (symbol?.name !== name) return false;
  const declaration = ctx.types.declarationOf(symbol);
  return declaration !== undefined && ctx.types.packageOf(declaration.file) === "@nestjs/typeorm";
}

/**
 * The entities a file registers to a connection by name: `TypeOrmModule.forFeature([Log], "logs")`
 * and `@InjectRepository(Log, "logs")`; without a name, the `default` connection.
 */
export function featuresIn(ctx: FileContext): Feature[] {
  const features: Feature[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const [first, second] = node.arguments;
      const connection = second === undefined ? "default" : literalText(unwrapped(second));
      const target = ts.isPropertyAccessExpression(callee) ? callee.name : callee;
      if (isNest(ctx, target, "forFeature") && first !== undefined && connection !== undefined) {
        const list = unwrapped(first);
        if (ts.isArrayLiteralExpression(list)) {
          for (const element of list.elements) {
            const entity = classId(ctx, element);
            if (entity !== undefined) features.push({ entity, connection });
          }
        }
      }
      if (
        isNest(ctx, target, "InjectRepository") &&
        first !== undefined &&
        connection !== undefined
      ) {
        const entity = classId(ctx, first);
        if (entity !== undefined) features.push({ entity, connection });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ctx.sourceFile);
  return features;
}

/**
 * The sources that may hold an entity (by its class's symbol id): those of the connections it is
 * registered to by name (`forFeature`, `@InjectRepository`); else those that list it, and those
 * whose `entities` is not read. Every source when none lists it, or the entity is not known.
 */
export function sourcesOfEntity(model: SourceModel, entity: string | undefined): SourceRead[] {
  const { sources, features } = model;
  if (entity === undefined) return [...sources];
  const connections = new Set(
    features.filter((one) => one.entity === entity).map((one) => one.connection),
  );
  const named = sources.filter((source) => source.name !== null && connections.has(source.name));
  if (named.length > 0) return named;
  const may = sources.filter(
    (source) => source.entities.kind === "unread" || source.entities.value.includes(entity),
  );
  return may.length === 0 ? [...sources] : may;
}

/** The driver that runs an entity's queries: one known driver, or why it is not known. */
export type DriverOfEntity =
  | { kind: "read"; type: string; fact: DriverFact; location: Location }
  | {
      kind: "unread";
      /** No data source; one whose `type` is not read; several drivers; a driver not in the table. */
      cause: "no-source" | "type-unread" | "several" | "not-known";
      why: string;
      /** What would make it read. */
      hint: string;
      location: Location | undefined;
    };

const WRITE_TYPE = "write `type` as a literal in the data source options";

/** The driver of the sources that may hold an entity, when they all name the same known one. */
export function driverOfEntity(model: SourceModel, entity: string | undefined): DriverOfEntity {
  const candidates = sourcesOfEntity(model, entity);
  const [first] = candidates;
  if (first === undefined) {
    return {
      kind: "unread",
      cause: "no-source",
      why: "no data source is in the project",
      hint: "create the data source with an object literal that sets `type`",
      location: undefined,
    };
  }
  for (const source of candidates) {
    if (source.driver.kind === "unread") {
      return {
        kind: "unread",
        cause: "type-unread",
        why: source.driver.why,
        hint: WRITE_TYPE,
        location: source.location,
      };
    }
  }
  const types = new Set(
    candidates.flatMap((source) => (source.driver.kind === "read" ? [source.driver.value] : [])),
  );
  if (types.size > 1) {
    const drivers = [...types].map((one) => `\`${one}\``).join(" and ");
    const globbed = candidates.find((source) => source.globs);
    return {
      kind: "unread",
      cause: "several",
      why:
        globbed === undefined
          ? `the project's data sources use ${drivers}, and which one holds the entity is not read`
          : `the project's data sources use ${drivers}, and one lists its entities as paths`,
      hint:
        globbed === undefined
          ? "list the entity classes in `entities`, or register the entity with `forFeature([Entity], name)`"
          : "list the entity classes in `entities`",
      location: (globbed ?? first).location,
    };
  }
  const [type] = types;
  const fact = type === undefined ? undefined : DRIVERS[type];
  if (type === undefined || fact === undefined) {
    return {
      kind: "unread",
      cause: "not-known",
      why:
        type === undefined
          ? "no driver of the data sources is read"
          : `the driver \`${type}\` is not one stateward knows`,
      hint: "turn the rule off for this project",
      location: first.location,
    };
  }
  return { kind: "read", type, fact, location: first.location };
}

/** A setting of `invalidWhereValuesBehavior` as written, or the version's default. */
export function whereSetting(
  written: string | null,
  fallback: WhereSetting,
): WhereSetting | "unread" {
  if (written === null) return fallback;
  return written === "ignore" || written === "throw" || written === "sql-null" ? written : "unread";
}
