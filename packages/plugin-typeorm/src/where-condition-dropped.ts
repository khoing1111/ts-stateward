import { defineRule, unreadFinding, versionSatisfies, offByDefaultText } from "@stateward/core";
import ts from "@stateward/core/typescript";
import type { FileContext, Location, ProjectContext, OffByDefault } from "@stateward/core";
import { DRIVERS, VERSION_RULES, WHERE_DEFAULTS } from "./facts.js";
import type { Effect as MethodEffect, Returns, WhereSetting } from "./facts.js";
import { featuresIn, modelOf, sourcesIn, sourcesOfEntity, whereSetting } from "./sources.js";
import type { Feature, SourceModel, SourceRead } from "./sources.js";
import {
  declaredAs,
  entityTypeOf,
  findApiOf,
  heldArgument,
  isConst,
  locationOf,
  objectLiteralOf,
  oneLine,
  onManager,
  onRepositoryOrManager,
  propertyOf,
  typeormCall,
  typeormVersionOf,
  unwrapped,
} from "./typeorm.js";
import type { Unread as Unreadable } from "@stateward/core";
import { knownNonEmpty } from "./non-empty.js";

/** What a read method does when its `where` loses its only conditions. */
type Effect = "every-row" | "first-row" | "count" | "exists";

/** What a dropped condition does: the call's effect, or a wider match when others stay. */
type Dropped = Effect | "others-only";

/** What a read with no condition left does, by what the facts table says the method returns. */
function effectOf(effect: MethodEffect, returns: Returns): Effect | undefined {
  if (effect === "load") {
    if (returns === "entity") return "first-row";
    if (returns === "entities" || returns === "entities-and-count") return "every-row";
    return undefined;
  }
  if (effect === "count") return "count";
  return effect === "exists" ? "exists" : undefined;
}

/** A `where` value whose type includes `undefined` or `null`. */
type Nullish = {
  location: Location;
  /** How the message names it: the value's code when short, else the property. */
  name: string;
  method: string;
  effect: Dropped;
  canBeUndefined: boolean;
  canBeNull: boolean;
  /** The id a TypeORM 0.2 `findOne(id)` takes, not a condition of a `where`. */
  byId: boolean;
  /** The symbol id of the entity class the query reads, when it is known: its data sources decide. */
  entityId: string | null;
};

type Unread = { message: string; hint: string; location: Location };

/** A `where` that is an array typed so it can be empty: with no element it has no condition. */
type EmptyArray = {
  location: Location;
  /** The `where` as the message names it: `conditions`. */
  name: string;
  method: string;
  effect: Effect;
  /** The entity the query reads, or null when its name is not known: `User`. */
  entity: string | null;
};

/**
 * What the TypeORM version says, as answers: before 0.3 (`findOne(id)`, conditions compared with
 * `NULL`), whether it has `invalidWhereValuesBehavior` (0.3.27 and later), and whether its default
 * is `throw` (1.0 and later); each `Unread` when the version does not say.
 */
type VersionAnswers = {
  legacy: boolean | Unreadable;
  option: boolean | Unreadable;
  throwsByDefault: boolean | Unreadable;
};

type Summary = {
  version: VersionAnswers;
  nullish: Nullish[];
  empty: EmptyArray[];
  unread: Unread[];
  sources: SourceRead[];
  features: Feature[];
  /** Calls whose reading depends on the version, which is not known: `findOne(id)`. */
  byVersion: { location: Location; method: string; name: string }[];
};

const EFFECT_TEXT: Record<Dropped, string> = {
  "others-only": "matches on the other conditions alone",
  "every-row": "returns every row",
  "first-row": "returns the first row of the table",
  count: "counts every row",
  exists: "returns `true` when the table has any row",
};

const SHORT_NAME = 40;

function nameOf(property: ts.PropertyAssignment | ts.ShorthandPropertyAssignment): string {
  if (ts.isShorthandPropertyAssignment(property)) return property.name.text;
  const value = unwrapped(property.initializer);
  const text = oneLine(value);
  // `{ id: undefined }` is named by its property: the value says nothing of where it comes from.
  const named =
    (ts.isIdentifier(value) && value.text !== "undefined") || ts.isPropertyAccessExpression(value);
  return named && text.length <= SHORT_NAME ? text : property.name.getText();
}

type Reader = {
  ctx: FileContext;
  /** The call as a message names it: `this.accounts.findBy(…)`. */
  call: string;
  method: string;
  effect: Effect;
  /** The entity the query reads, or null when its name is not known. */
  entity: string | null;
  /** The symbol id of the entity class, when it is a class. */
  entityId: string | null;
  out: Summary;
};

const WRITE_LITERAL =
  "write the `where` as an object literal in the call, or a `const` holding one";
const WRITE_PROPERTIES = "write each condition of the `where` as `name: value`";

function unreadWhere(reader: Reader, node: ts.Node, what: string, hint = WRITE_LITERAL): void {
  reader.out.unread.push({
    message: `not checked: whether a value in the \`where\` of \`${reader.call}\` can be \`undefined\`: ${what}`,
    hint,
    location: locationOf(node, reader.ctx.file),
  });
}

/** The conditions of a `where` object, nested relation conditions included. */
type Conditions = {
  /** Conditions that always stay in the query: a value that is never `undefined` or `null`. */
  kept: number;
  /** Conditions TypeORM drops when their value is `undefined` or `null`. */
  droppable: Omit<Nullish, "method" | "effect" | "byId" | "entityId">[];
};

function readValue(
  reader: Reader,
  property: ts.PropertyAssignment | ts.ShorthandPropertyAssignment,
  into: Conditions,
): void {
  const { types } = reader.ctx;
  const value = ts.isShorthandPropertyAssignment(property)
    ? property.name
    : unwrapped(property.initializer);
  if (ts.isPropertyAssignment(property)) {
    // A nested relation condition (`{ owner: { id } }`) adds its own conditions to the `where`.
    const nested = objectLiteralOf(types, property.initializer);
    if (nested !== undefined) {
      readConditions(reader, nested, into);
      return;
    }
  }
  // A type that does not resolve (a package not installed or not built) is `stateward/imports`'s
  // to report, once per file; read as a value, every one of them would look nullable.
  if (types.isErrorType(value)) {
    into.kept += 1;
    return;
  }
  const text = types.typeTextOf(value);
  const name = nameOf(property);
  if (text === "any" || text === "unknown") {
    reader.out.unread.push({
      message: `not checked: whether \`${name}\` can be \`undefined\`: it is typed \`${text}\``,
      hint: `give \`${name}\` a type`,
      location: locationOf(value, reader.ctx.file),
    });
    into.kept += 1;
    return;
  }
  const canBeUndefined = types.canBeUndefined(value);
  const canBeNull = types.canBeNull(value);
  if (!canBeUndefined && !canBeNull) {
    into.kept += 1;
    return;
  }
  into.droppable.push({
    location: locationOf(value, reader.ctx.file),
    name,
    canBeUndefined,
    canBeNull,
  });
}

function readConditions(
  reader: Reader,
  object: ts.ObjectLiteralExpression,
  into: Conditions,
): void {
  for (const property of object.properties) {
    if (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) {
      readValue(reader, property, into);
    } else {
      unreadWhere(reader, property, "part of it is spread or computed", WRITE_PROPERTIES);
      into.kept += 1;
    }
  }
}

/**
 * Reads one object of a `where`. Measured on TypeORM 0.3.17: a dropped condition next to one that
 * stays widens the match to the others; an object left with no condition matches every row; in an
 * array, an element left with no condition is left out of the `OR` (all of them: an SQL error).
 */
function readObject(reader: Reader, object: ts.ObjectLiteralExpression, inArray: boolean): void {
  const conditions: Conditions = { kept: 0, droppable: [] };
  readConditions(reader, object, conditions);
  if (conditions.kept === 0 && inArray) return;
  const effect = conditions.kept === 0 ? reader.effect : "others-only";
  for (const found of conditions.droppable) {
    reader.out.nullish.push({
      ...found,
      method: reader.method,
      effect,
      byId: false,
      entityId: reader.entityId,
    });
  }
}

/** The array literal `node` is, or that a `const` of the project it names holds. */
function arrayLiteralOf(
  reader: Reader,
  node: ts.Expression,
): ts.ArrayLiteralExpression | undefined {
  if (ts.isArrayLiteralExpression(node)) return node;
  if (!ts.isIdentifier(node)) return undefined;
  const found = declaredAs(reader.ctx.types, node);
  if (found.kind !== "own" || !ts.isVariableDeclaration(found.node) || !isConst(found.node)) {
    return undefined;
  }
  const initializer = found.node.initializer;
  if (initializer === undefined) return undefined;
  const value = unwrapped(initializer);
  return ts.isArrayLiteralExpression(value) ? value : undefined;
}

/**
 * Reads a `where`: an object literal, an array of them, or a `const` holding one. A `where` built
 * elsewhere whose type is an array that can be empty is a finding of its own. Measured on TypeORM
 * 0.3.17 and 1.1.3: an empty array adds no condition, and `find` returns every row.
 */
function readWhere(reader: Reader, where: ts.Expression, inArray = false): void {
  const bare = unwrapped(where);
  const list = arrayLiteralOf(reader, bare);
  if (list !== undefined) {
    for (const element of list.elements) readWhere(reader, element, true);
    return;
  }
  const object = objectLiteralOf(reader.ctx.types, bare);
  if (object !== undefined) {
    readObject(reader, object, inArray);
    return;
  }
  if (
    !inArray &&
    reader.ctx.types.arrayCanBeEmpty(bare) === true &&
    !knownNonEmpty(reader.ctx.types, bare, bare)
  ) {
    const text = oneLine(bare);
    reader.out.empty.push({
      location: locationOf(bare, reader.ctx.file),
      name: text.length <= SHORT_NAME ? text : "the `where` array",
      method: reader.method,
      effect: reader.effect,
      entity: reader.entity,
    });
  }
  unreadWhere(reader, bare, "it is built outside the call");
}

/**
 * The value of the `const` a shorthand property names, found by name in the enclosing blocks (a
 * shorthand name resolves to the property, not the variable).
 */
function shorthandConst(property: ts.ShorthandPropertyAssignment): ts.Expression | undefined {
  const name = property.name.text;
  let at: ts.Node = property;
  while (!ts.isSourceFile(at)) {
    at = at.parent;
    // A parameter of that name is a value built outside the call.
    if (
      ts.isFunctionLike(at) &&
      at.parameters.some((one) => ts.isIdentifier(one.name) && one.name.text === name)
    ) {
      return undefined;
    }
    if (!ts.isBlock(at) && !ts.isSourceFile(at)) continue;
    const declaration = at.statements
      .filter((statement) => statement.getStart() < property.getStart())
      .flatMap((statement) =>
        ts.isVariableStatement(statement) ? statement.declarationList.declarations : [],
      )
      .find((one) => ts.isIdentifier(one.name) && one.name.text === name);
    if (declaration !== undefined) {
      return isConst(declaration) ? declaration.initializer : undefined;
    }
  }
  return undefined;
}

function readOptions(reader: Reader, options: ts.Expression): void {
  const object = objectLiteralOf(reader.ctx.types, options);
  if (object === undefined) {
    unreadWhere(reader, options, "its options are built outside the call");
    return;
  }
  const where = propertyOf(object, "where");
  // `find({ where })` holds the `where` in a variable of the same name: `where: where`.
  const shorthand = object.properties.find(
    (p): p is ts.ShorthandPropertyAssignment =>
      ts.isShorthandPropertyAssignment(p) && p.name.text === "where",
  );
  if (where !== undefined) readWhere(reader, where.initializer);
  else if (shorthand !== undefined) readWhere(reader, shorthandConst(shorthand) ?? shorthand.name);
  else if (
    object.properties.some(
      (p) => !ts.isPropertyAssignment(p) && !ts.isShorthandPropertyAssignment(p),
    )
  ) {
    unreadWhere(reader, options, "its options are spread or computed", WRITE_PROPERTIES);
  }
}

/** The 0.2 methods that take an id first, and return the first row for `undefined` or `null`. */
const FIRST_ROW_BY_ID: ReadonlySet<string> = new Set(["findOne", "findOneOrFail"]);

/**
 * TypeORM 0.2 (`EntityManager.findOne`, 0.2.24): an id, the conditions or the options come first.
 * A condition with an `undefined` value is compared with `NULL`, so it matches nothing; but an
 * `undefined` or `null` first argument is neither an id nor an object, and the query takes the
 * first row of the table.
 */
function readLegacyId(
  ctx: FileContext,
  method: string,
  argument: ts.Expression | undefined,
  out: Summary,
): void {
  if (argument === undefined) return;
  const value = unwrapped(argument);
  if (objectLiteralOf(ctx.types, value) !== undefined || ctx.types.isErrorType(value)) return;
  const text = oneLine(value);
  const name = text.length <= SHORT_NAME ? text : "the id";
  const typeText = ctx.types.typeTextOf(value);
  if (typeText === "any" || typeText === "unknown") {
    out.unread.push({
      message: `not checked: whether \`${name}\` can be \`undefined\`: it is typed \`${typeText}\``,
      hint: `give \`${name}\` a type`,
      location: locationOf(value, ctx.file),
    });
    return;
  }
  const canBeUndefined = ctx.types.canBeUndefined(value);
  const canBeNull = ctx.types.canBeNull(value);
  if (!canBeUndefined && !canBeNull) return;
  out.nullish.push({
    location: locationOf(value, ctx.file),
    name,
    method,
    effect: "first-row",
    canBeUndefined,
    canBeNull,
    byId: true,
    entityId: null,
  });
}

/** The entity class of a call: a repository's type argument, or a manager's first argument. */
function entityOfCall(
  ctx: FileContext,
  call: ts.CallExpression,
  receiver: ts.Expression,
  manager: boolean,
): { name: string | null; id: string | null } {
  if (!manager) {
    const found = entityTypeOf(ctx.types, receiver);
    if (found?.kind !== "class") return { name: null, id: null };
    const id =
      found.declaration.name === undefined
        ? undefined
        : ctx.types.symbolAt(found.declaration.name)?.id;
    return { name: found.name, id: id ?? null };
  }
  const target = call.arguments[0];
  const bare = target === undefined ? undefined : unwrapped(target);
  if (bare === undefined || !ts.isIdentifier(bare)) return { name: null, id: null };
  const declared = declaredAs(ctx.types, bare);
  return {
    name: oneLine(bare),
    id: declared.kind === "own" && ts.isClassDeclaration(declared.node) ? declared.id : null,
  };
}

/** Whether an argument is read as an id before 0.3 and as options from 0.3: not an object. */
function isIdLike(ctx: FileContext, argument: ts.Expression): boolean {
  const value = unwrapped(argument);
  return objectLiteralOf(ctx.types, value) === undefined && !ctx.types.isErrorType(value);
}

function readCall(
  ctx: FileContext,
  call: ts.CallExpression,
  api: "legacy" | "current" | "unread",
  out: Summary,
): void {
  const found = typeormCall(ctx, call);
  if (found === undefined || !onRepositoryOrManager(found)) return;
  const fact = found.fact;
  const effect = fact === undefined ? undefined : effectOf(fact.effect, fact.returns);
  const held = heldArgument(found);
  if (effect === undefined || held === undefined) return;
  const argument = held.node;
  if (api !== "current" && FIRST_ROW_BY_ID.has(found.method)) {
    if (api === "legacy") readLegacyId(ctx, found.method, argument, out);
    else if (isIdLike(ctx, argument)) {
      const text = oneLine(argument);
      out.byVersion.push({
        location: locationOf(argument, ctx.file),
        method: found.method,
        name: text.length <= SHORT_NAME ? text : "the first argument",
      });
    }
    if (api === "legacy" || isIdLike(ctx, argument)) return;
  }
  // Before 0.3 a condition with an `undefined` value is compared with `NULL` and matches nothing.
  if (api === "legacy") return;
  const entity = entityOfCall(ctx, call, found.receiver, onManager(found));
  const reader: Reader = {
    ctx,
    call: `${oneLine(found.receiver)}.${found.method}(…)`,
    method: found.method,
    effect,
    entity: entity.name,
    entityId: entity.id,
    out,
  };
  if (held.holds === "options") readOptions(reader, argument);
  else readWhere(reader, argument);
}

function summarize(ctx: FileContext): Summary | undefined {
  const out: Summary = {
    version: { legacy: false, option: false, throwsByDefault: false },
    nullish: [],
    empty: [],
    unread: [],
    sources: sourcesIn(ctx),
    features: featuresIn(ctx),
    byVersion: [],
  };
  const found = findApiOf(ctx.file);
  const api = typeof found === "object" ? "unread" : found;
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) readCall(ctx, node, api, out);
    ts.forEachChild(node, visit);
  };
  visit(ctx.sourceFile);
  if (
    out.nullish.length === 0 &&
    out.empty.length === 0 &&
    out.unread.length === 0 &&
    out.sources.length === 0 &&
    out.features.length === 0 &&
    out.byVersion.length === 0
  ) {
    return undefined;
  }
  const version = typeormVersionOf(ctx.file);
  out.version = {
    legacy: versionSatisfies(version, VERSION_RULES.legacyFind.range),
    option: versionSatisfies(version, VERSION_RULES.whereOption.range),
    throwsByDefault: versionSatisfies(version, VERSION_RULES.whereThrowsByDefault.range),
  };
  return out;
}

function headline(found: Nullish): string {
  const value = found.canBeUndefined ? "undefined" : "null";
  return `\`${found.name}\` can be \`${value}\`, and \`${found.method}\` then ignores it and ${EFFECT_TEXT[found.effect]}`;
}

function emptyHeadline(found: EmptyArray): string {
  const name = found.name.startsWith("the ") ? found.name : `\`${found.name}\``;
  return `${name} can be empty, and \`${found.method}\` then has no condition and ${EFFECT_TEXT[found.effect]}`;
}

function emptyHint(found: EmptyArray): string {
  const tuple =
    found.entity === null
      ? "type it as a tuple with at least one element"
      : `type it \`[FindOptionsWhere<${found.entity}>, ...FindOptionsWhere<${found.entity}>[]]\``;
  return [
    "one of",
    "- check its length before the query, and return or throw when it is empty",
    `- or ${tuple}; a length check does not narrow an array to that type, so build it with a guard:`,
    "    const isNonEmpty = <T>(items: T[]): items is [T, ...T[]] =>",
    "      items.length > 0;",
  ].join("\n");
}

function hint(found: Nullish): string {
  if (found.byId) return `check \`${found.name}\` before the query`;
  return `check \`${found.name}\` before the query, or use \`IsNull()\` to match NULL`;
}

/**
 * What the data sources that may hold the query's entity do with this value: every one throws or
 * matches `IS NULL` (`protected`), one drops it (`unprotected`), or a source's setting is not read.
 */
type Protection =
  "protected" | "unprotected" | "not-sql" | { unread: string; at: Location } | "no-data-source";

const SAFE_UNDEFINED: ReadonlySet<WhereSetting> = new Set(["throw"]);
const SAFE_NULL: ReadonlySet<WhereSetting> = new Set(["throw", "sql-null"]);

function protection(
  found: { canBeUndefined: boolean; canBeNull: boolean; entityId: string | null },
  model: SourceModel,
  defaults: { undefined: WhereSetting; null: WhereSetting },
): Protection {
  const candidates = sourcesOfEntity(model, found.entityId ?? undefined);
  if (candidates.length === 0) return "no-data-source";
  if (candidates.every(isMongo)) return "not-sql";
  // A source not read may hold the entity: not checked, even when another one drops the value.
  for (const source of candidates) {
    if (source.where.kind === "unread") {
      return { unread: `${source.where.why} (\`${source.written}\`)`, at: source.location };
    }
  }
  for (const source of candidates) {
    if (source.where.kind === "unread") continue;
    const undefinedSetting = whereSetting(source.where.value.undefined, defaults.undefined);
    const nullSetting = whereSetting(source.where.value.null, defaults.null);
    if (undefinedSetting === "unread" || nullSetting === "unread") {
      return {
        unread: `a setting of its \`invalidWhereValuesBehavior\` is not one TypeORM declares (\`${source.written}\`)`,
        at: source.location,
      };
    }
    if (found.canBeUndefined && !SAFE_UNDEFINED.has(undefinedSetting)) return "unprotected";
    if (found.canBeNull && !SAFE_NULL.has(nullSetting)) return "unprotected";
  }
  return "protected";
}

/**
 * A MongoDB data source: it runs no SQL, so its `where` is not this rule's (`DataSource.manager` of
 * a MongoDB data source is typed `EntityManager`).
 */
function isMongo(source: SourceRead): boolean {
  return source.driver.kind === "read" && DRIVERS[source.driver.value]?.relational === false;
}

/**
 * The default `invalidWhereValuesBehavior` of the version, or why it is not known; undefined
 * before 0.3.27, which has no such option and drops every such value.
 */
function defaultsOf(
  version: VersionAnswers,
): { undefined: WhereSetting; null: WhereSetting } | undefined | Unreadable {
  if (typeof version.option === "object") return version.option;
  if (!version.option) return undefined;
  if (typeof version.throwsByDefault === "object") return version.throwsByDefault;
  return version.throwsByDefault ? WHERE_DEFAULTS["1.0"] : WHERE_DEFAULTS["0.3.27"];
}

function checkOne(
  found: Nullish,
  version: VersionAnswers,
  model: SourceModel,
  ctx: ProjectContext,
): void {
  const what = `whether \`${found.method}\` ignores \`${found.name}\``;
  const notKnown = (why: Unreadable): void => {
    ctx.unknown({
      ...unreadFinding(why, { what, hint: "install `typeorm`" }),
      location: found.location,
    });
  };
  const problem = { message: headline(found), hint: hint(found), location: found.location };
  const candidates = sourcesOfEntity(model, found.entityId ?? undefined);
  if (candidates.length > 0 && candidates.every(isMongo)) return;
  // `findOne(id)` before 0.3 takes the first row for an `undefined` id, whatever the options.
  if (found.byId) {
    ctx.report(problem);
    return;
  }
  const defaults = defaultsOf(version);
  if (defaults !== undefined && "kind" in defaults) {
    notKnown(defaults);
    return;
  }
  if (defaults === undefined) {
    ctx.report(problem);
    return;
  }
  const state = protection(found, model, defaults);
  if (state === "protected" || state === "not-sql") return;
  if (state === "unprotected") {
    ctx.report(problem);
    return;
  }
  ctx.unknown({
    message: `not checked: ${what}: ${
      state === "no-data-source" ? "no data source is in the project" : state.unread
    }`,
    hint: "create the data source with an object literal that sets `invalidWhereValuesBehavior`",
    location: found.location,
  });
}

/**
 * Whether no value can be dropped in the project: the version throws by default and no data
 * source's setting is `ignore`. A `where` that is not read cannot drop a condition then.
 */
function neverDrops(version: VersionAnswers, model: SourceModel): boolean {
  const defaults = defaultsOf(version);
  if (defaults === undefined || "kind" in defaults) return false;
  const both = { canBeUndefined: true, canBeNull: true, entityId: null };
  return model.sources.length > 0 && protection(both, model, defaults) === "protected";
}

/** Off by default since 1.3: 2 of 5 of its findings checked on real projects were right. */
const OFF_BY_DEFAULT: OffByDefault = { since: "1.3", right: 2, checked: 5 };

const EXPLAIN = `# typeorm/where-condition-dropped

When \`orgId\` is \`undefined\`, \`invoicesOf\` returns the invoices of every organization.

\`\`\`ts example-bad
import { Column, Entity, PrimaryGeneratedColumn, Repository } from "typeorm";

@Entity()
export class Invoice {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "text" })
  orgId!: string;
}

export function invoicesOf(invoices: Repository<Invoice>, orgId?: string) {
  return invoices.find({ where: { orgId } });
}
\`\`\`

Check the value before the query, so the condition is always there:

\`\`\`ts example-good
import { Column, Entity, PrimaryGeneratedColumn, Repository } from "typeorm";

@Entity()
export class Invoice {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "text" })
  orgId!: string;
}

export function invoicesOf(invoices: Repository<Invoice>, orgId?: string) {
  if (orgId === undefined) throw new Error("orgId is required");
  return invoices.find({ where: { orgId } });
}
\`\`\`

There is no quick fix: throw when the value is missing, or use \`IsNull()\` to match NULL.

## Why it matters

TypeORM's \`FindOptionsWhere\` makes every property optional, so TypeScript accepts \`{ orgId }\` when \`orgId\` can be \`undefined\`. At run time TypeORM 0.3 skips a condition whose value is \`undefined\` or \`null\`. Measured on TypeORM 0.3.17 with PostgreSQL 16:

- \`find({ where: { orgId: undefined } })\` runs with no \`WHERE\` and returns every row, other tenants' included; \`findOneBy({ id: undefined })\` returns an unrelated row;
- \`find({ where: { orgId: undefined, status: "open" } })\` returns the open rows of every tenant: the other conditions stay;
- in an array (\`where: [{ orgId }, { ownerId }]\`), an object left with no condition is left out of the \`OR\`, which matches fewer rows, so it is not reported; when every object is left empty, the query fails with an SQL error;
- a \`where\` array with no element adds no condition: \`find({ where: conditions })\` with \`conditions\` empty returns every row, on TypeORM 1.1 too. A \`where\` typed \`T[]\` or \`readonly T[]\` is reported; a tuple with at least one element (\`[T, ...T[]]\`) and an array written in the code are not. Nor is an array after an earlier \`if (items.length === 0)\` (or \`!items.length\`, \`items.length < 1\`) in the same function that returns or throws, while \`items\` is not assigned again, or in the false branch of \`items.length === 0 ? [] : find({ where: items })\`: the guard counts for \`items\` itself and for \`items.map(…)\`, and for no other method (\`filter\` and \`flatMap\` can return an empty array).

It reads \`find\`, \`findBy\`, \`findAndCount\`, \`findAndCountBy\`, \`findOne\`, \`findOneBy\`, \`findOneOrFail\`, \`findOneByOrFail\`, \`count\`, \`countBy\`, \`exist\`, \`exists\` and \`existsBy\` on a repository or an entity manager, recognised by their declaration in \`typeorm\`. A \`where\` can be an object literal, an array of them, nested relation conditions, or a \`const\` holding one.

The TypeORM version comes from the installed \`typeorm\`, else the version a lockfile (\`package-lock.json\`, \`pnpm-lock.yaml\`, \`yarn.lock\`) gives it, else the range in package.json, when every version of the range falls on the same side of each line below:

- before 0.3: \`findOne(id)\` and \`findOneOrFail(id)\` with an id that can be \`undefined\` or \`null\` are reported, since the query then returns the first row; a condition with such a value is compared with \`NULL\` and matches nothing, so it is not (read from TypeORM 0.2.24's \`EntityManager.findOne\`);
- before 0.3.27: every such value is reported;
- from 0.3.27: reported unless the data source sets \`invalidWhereValuesBehavior\` to \`throw\` (\`null\` may also be \`sql-null\`);
- from 1.0: each setting defaults to \`throw\`, so a value is reported only when the data source sets it to \`ignore\`: \`invalidWhereValuesBehavior: { undefined: "ignore" }\` drops the condition again (TypeORM 1.1.3, \`SelectQueryBuilder.js:2614-2620\`; measured on PostgreSQL 16: every row).

A query whose entity is held only by MongoDB data sources is not read: MongoDB runs no SQL. The settings are read from each data source (\`new DataSource(…)\`, \`TypeOrmModule.forRoot(…)\`, a \`forRootAsync\` factory that returns an object literal). A query is judged by the data sources that may hold its entity: those whose \`entities\` list it, and those whose \`entities\` is not a list of classes.

An array that can be empty is reported in every version, as a warning.

The pack is experimental: its findings have not yet been measured on enough real projects.

## When it says “not checked”

- the \`where\` or the options are built outside the call (a variable, a function's result), spread or computed;
- a value is typed \`any\` or \`unknown\`;
- on 0.3.27 and later, the project has no data source, or the options of one that may hold the entity are not an object literal or a \`const\` holding one;
- \`findOne(id)\` or \`findOneOrFail(id)\` when the version is not known: before 0.3 the argument is an id, from 0.3 the options;
- the TypeORM version cannot be read, or the range in package.json spans one of the versions above.

## What it does not catch

- a value whose type does not resolve (a package that is not installed or not built): \`stateward/imports\` reports the import once per file;
- \`update\` and \`delete\`: with such a value they compare with \`NULL\` and match nothing, which loses no data;
- query builders (\`where("a.org_id = :org", { org })\`);
- an empty \`where\` written as such (\`findOneBy({})\`, \`where: []\`): both return every row;
- \`In(ids)\` with an empty \`ids\`: TypeORM writes \`0=1\`, which matches nothing;
- static methods of \`BaseEntity\` (\`Invoice.find(…)\`).

## Turn it on or off

${offByDefaultText(OFF_BY_DEFAULT)}

\`\`\`ts
addons: ["typeorm/where-condition-dropped"]
rules: { "typeorm/where-condition-dropped": "warning" } // on, as a warning
\`\`\`
`;

export const whereConditionDropped = defineRule<Summary>({
  kind: "project",
  meta: {
    description:
      "A `find` or `findOneBy` whose `where` has a value that can be `undefined` or `null`, or is an array that can be empty: TypeORM drops that condition, so the query matches more rows than written, up to every row of the table.",
    summary:
      "a TypeORM query whose `where` loses a condition when a value is `undefined` or `null`, or has none when an array is empty",
    defaultSeverity: "error",
    tier: "addon",
    addon: "where-condition-dropped",
    offByDefault: OFF_BY_DEFAULT,
    group: "queries",
    explain: EXPLAIN,
  },
  summarize,
  check(summaries, ctx) {
    const model = modelOf(summaries.values());
    for (const summary of summaries.values()) {
      // An empty array adds no condition in every version measured, 1.x included.
      for (const found of summary.empty) {
        ctx.report({
          message: emptyHeadline(found),
          // A warning, not an error: an empty list may be meant to match every row.
          severity: "warning",
          hint: emptyHint(found),
          location: found.location,
        });
      }
    }
    for (const summary of summaries.values()) {
      for (const found of summary.byVersion) {
        const legacy = summary.version.legacy;
        const why = typeof legacy === "object" ? legacy : undefined;
        if (why === undefined) continue;
        ctx.unknown({
          ...unreadFinding(why, {
            what: `whether \`${found.method}\` reads \`${found.name}\` as an id`,
            hint: "install `typeorm`, or declare its version in package.json",
          }),
          location: found.location,
        });
      }
      if (neverDrops(summary.version, model)) continue;
      for (const unread of summary.unread) ctx.unknown(unread);
      for (const found of summary.nullish) checkOne(found, summary.version, model, ctx);
    }
  },
});
