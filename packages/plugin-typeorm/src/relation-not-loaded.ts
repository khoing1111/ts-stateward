import { defineRule } from "@stateward/core";
import ts from "@stateward/core/typescript";
import type { FileContext } from "@stateward/core";
import { flowsOf } from "./builders.js";
import type { Flow, Step } from "./builders.js";
import { entityClassOf, relationsOf } from "./entities.js";
import type { Relation } from "./entities.js";
import { idOf, loadedValues } from "./loads.js";
import type { Load, Loaded } from "./loads.js";
import {
  declaredAs,
  findApiOf,
  heldArgument,
  legacyArgument,
  literalText,
  objectLiteralOf,
  oneLine,
  propertyOf,
  typeormCall,
  unwrapped,
} from "./typeorm.js";

/** What a load loads: the relations it names, whether eager ones come too, or what is not read. */
type Loading =
  | {
      kind: "read";
      names: Set<string>;
      eager: boolean;
      /** The alias of a query builder load (`user`): its fix is a join, not `relations`. */
      alias: string | undefined;
      /** Every relation holds something: `loadRelationIds` puts the ids in each. */
      all: boolean;
    }
  /** `hint`: the fix line for a read of `variable.property`, written with those names. */
  | { kind: "unread"; why: string; hint: (variable: string, property: string) => string };

const OPTIONS_HINT = (): string =>
  "write the options as an object literal in the call, with `relations` in it";

/** The relations a `relations` value names: `{ orders: true }`, `["orders", "orders.items"]`. */
function relationNames(value: ts.Expression): Set<string> | undefined {
  const bare = unwrapped(value);
  const names = new Set<string>();
  if (ts.isArrayLiteralExpression(bare)) {
    for (const element of bare.elements) {
      const text = literalText(unwrapped(element));
      if (text === undefined) return undefined;
      names.add(text.split(".")[0] ?? text);
    }
    return names;
  }
  if (!ts.isObjectLiteralExpression(bare)) return undefined;
  for (const property of bare.properties) {
    if (!ts.isPropertyAssignment(property)) return undefined;
    const key = ts.isIdentifier(property.name) ? property.name.text : literalText(property.name);
    if (key === undefined) return undefined;
    const loaded = unwrapped(property.initializer);
    if (loaded.kind === ts.SyntaxKind.FalseKeyword) continue;
    if (loaded.kind !== ts.SyntaxKind.TrueKeyword && !ts.isObjectLiteralExpression(loaded)) {
      return undefined;
    }
    names.add(key);
  }
  return names;
}

/** The relations `join: { alias, leftJoinAndSelect: { order: "user.orders" } }` selects. */
function joinNames(value: ts.Expression): Set<string> | undefined {
  const object = unwrapped(value);
  if (!ts.isObjectLiteralExpression(object)) return undefined;
  const alias = propertyOf(object, "alias");
  const main = alias === undefined ? undefined : literalText(unwrapped(alias.initializer));
  if (main === undefined) return undefined;
  const names = new Set<string>();
  for (const key of ["leftJoinAndSelect", "innerJoinAndSelect"]) {
    const joins = propertyOf(object, key);
    if (joins === undefined) continue;
    const map = unwrapped(joins.initializer);
    if (!ts.isObjectLiteralExpression(map)) return undefined;
    for (const property of map.properties) {
      if (!ts.isPropertyAssignment(property)) return undefined;
      const path = literalText(unwrapped(property.initializer));
      if (path === undefined) return undefined;
      const [from, name] = path.split(".");
      if (from === main && name !== undefined) names.add(name);
    }
  }
  return names;
}

function optionsLoading(ctx: FileContext, load: Load): Loading {
  // Only find options can name relations: a `By` method's argument is the `where`.
  if (heldArgument(load.found)?.holds !== "options")
    return { kind: "read", names: new Set(), eager: true, alias: undefined, all: false };
  const index = load.via === "manager" ? 1 : 0;
  const first = load.call.arguments[index];
  // TypeORM 0.2: `findOne(id)` and `findOne(conditions)` take their options second.
  const api = first === undefined ? undefined : findApiOf(ctx.file);
  const firstKind =
    first === undefined || api === "current" ? undefined : legacyArgument(ctx.types, first);
  if (typeof api === "object" && (firstKind === "id" || firstKind === "conditions")) {
    // Before 0.3 the first argument is read as an id or the conditions, from 0.3 as the options:
    // without the version, which one it is is not known.
    const hint = api.hint ?? "install `typeorm`, or declare its version in package.json";
    return { kind: "unread", why: api.reason, hint: () => hint };
  }
  const legacy = api === "legacy" ? firstKind : undefined;
  const argument =
    legacy === "id" || legacy === "conditions" ? load.call.arguments[index + 1] : first;
  if (argument === undefined)
    return { kind: "read", names: new Set(), eager: true, alias: undefined, all: false };
  const options = objectLiteralOf(ctx.types, argument);
  if (options === undefined) {
    return {
      kind: "unread",
      why: `the options of \`${load.method}\` are built outside the call`,
      hint: OPTIONS_HINT,
    };
  }
  const names = new Set<string>();
  const relations = propertyOf(options, "relations");
  const shorthand = options.properties.some(
    (p) => ts.isShorthandPropertyAssignment(p) && p.name.text === "relations",
  );
  if (
    relations === undefined &&
    !shorthand &&
    options.properties.some((p) => ts.isSpreadAssignment(p))
  ) {
    return {
      kind: "unread",
      why: `the options of \`${load.method}\` are spread`,
      hint: OPTIONS_HINT,
    };
  }
  if (relations !== undefined || shorthand) {
    const named = relations === undefined ? undefined : relationNames(relations.initializer);
    if (named === undefined) {
      return {
        kind: "unread",
        why: `the \`relations\` of \`${load.method}\` are not written in the call`,
        hint: (_variable, property) =>
          `write \`relations\` as an object literal in the call: \`relations: { ${property}: true }\``,
      };
    }
    for (const name of named) names.add(name);
  }
  const join = propertyOf(options, "join");
  if (join !== undefined) {
    const joined = joinNames(join.initializer);
    if (joined === undefined) {
      return {
        kind: "unread",
        why: `the \`join\` of \`${load.method}\` is not written as literals`,
        hint: (_variable, property) =>
          `write \`join\` with string literals, or load the relation with \`relations: { ${property}: true }\``,
      };
    }
    for (const name of joined) names.add(name);
  }
  const ids = propertyOf(options, "loadRelationIds");
  const all = ids !== undefined && unwrapped(ids.initializer).kind !== ts.SyntaxKind.FalseKeyword;
  const eagerOption = propertyOf(options, "loadEagerRelations");
  const eager =
    eagerOption === undefined ||
    unwrapped(eagerOption.initializer).kind !== ts.SyntaxKind.FalseKeyword;
  return { kind: "read", names, eager, alias: undefined, all };
}

/** The relations a query builder flow joins and selects; eager relations are not loaded by it. */
function builderLoading(flow: Flow | undefined): Loading {
  const alias = flow?.segments.find((segment) => segment.fresh)?.alias;
  const unread = (why: string): Loading => ({
    kind: "unread",
    why,
    hint: (variable, property) =>
      `join it in the function that loads it: \`.leftJoinAndSelect("${alias ?? variable}.${property}", "${property}")\``,
  });
  if (flow === undefined) return unread("the query builder is not read");
  const start = flow.segments[0];
  if (start === undefined || !start.fresh || alias === undefined) {
    return unread("the query builder is created in another function");
  }
  const escape = flow.escapes[0];
  if (escape !== undefined) return unread(`the query builder is passed to \`${escape.callee}\``);
  const steps = flow.segments.flatMap((segment) => segment.steps);
  const selected = new Set<string>();
  const joinOf = (step: Step) => (step.fact?.step?.kind === "join" ? step.fact.step : undefined);
  const plainJoin = steps.some((step) => joinOf(step)?.selects === false);
  for (const step of steps) {
    if (!plainJoin || step.fact?.step?.kind !== "select") continue;
    const [first] = step.call.arguments;
    const bare = first === undefined ? undefined : unwrapped(first);
    const texts =
      bare !== undefined && ts.isArrayLiteralExpression(bare)
        ? bare.elements.map((element) => literalText(unwrapped(element)))
        : [literalText(bare)];
    for (const text of texts) {
      if (text === undefined) return unread("a selection is not a string literal");
      selected.add(text.split(".")[0] ?? text);
    }
  }
  const names = new Set<string>();
  let all = false;
  for (const step of steps) {
    if (step.fact?.step?.kind === "relation-ids") all = true;
    const join = joinOf(step);
    if (join?.maps === true) {
      const [target] = step.call.arguments;
      const path = target === undefined ? undefined : literalText(unwrapped(target));
      if (path === undefined) return unread("a mapped join is not a string literal");
      const [from, name] = path.split(".");
      if (from === alias && name !== undefined) names.add(name);
      continue;
    }
    if (join === undefined) continue;
    const plain = !join.selects;
    const [target, aliasArgument] = step.call.arguments;
    const path = target === undefined ? undefined : literalText(unwrapped(target));
    const joined = aliasArgument === undefined ? undefined : literalText(unwrapped(aliasArgument));
    if (path === undefined || joined === undefined) return unread("a join is not a string literal");
    if (plain && !selected.has(joined)) continue;
    const [from, name] = path.split(".");
    if (from === alias && name !== undefined) names.add(name);
  }
  return { kind: "read", names, eager: false, alias, all };
}

function loadingOf(ctx: FileContext, load: Load, flows: readonly Flow[]): Loading {
  if (load.via !== "builder") return optionsLoading(ctx, load);
  const flow = flows.find((one) =>
    one.segments.some((segment) => segment.steps.some((step) => step.call === load.call)),
  );
  return builderLoading(flow);
}

/** The `By` methods and the method with options that loads the same rows. */
const WITH_RELATIONS: ReadonlyMap<string, string> = new Map([
  ["findBy", "find"],
  ["findOneBy", "findOne"],
  ["findOneByOrFail", "findOneOrFail"],
]);

/** How to load the relation with the load the code has: a join, an option, or the method with options. */
function loadHint(
  ctx: FileContext,
  load: Load,
  alias: string | undefined,
  property: string,
): string {
  if (alias !== undefined) {
    return `load it: \`.leftJoinAndSelect("${alias}.${property}", "${property}")\``;
  }
  if (findApiOf(ctx.file) !== "current") {
    // TypeORM 0.2 names relations in an array, and takes the options after an id or conditions;
    // 0.3 reads the array too, so it is the fix when the version is not known.
    const relations = `relations: [${JSON.stringify(property)}]`;
    const index = load.via === "manager" ? 1 : 0;
    const first = load.call.arguments[index];
    const kind = first === undefined ? "options" : legacyArgument(ctx.types, first);
    if (
      (kind === "id" || kind === "conditions") &&
      first !== undefined &&
      load.call.arguments.length === index + 1
    ) {
      const head = load.call.arguments.slice(0, index + 1).map((one) => oneLine(one));
      return `load it: \`${load.method}(${head.join(", ")}, { ${relations} })\``;
    }
    return `load it: add \`${relations}\` to the options of \`${load.method}\``;
  }
  const relations = `relations: { ${property}: true }`;
  const withOptions = WITH_RELATIONS.get(load.method);
  if (withOptions === undefined) {
    return `load it: add \`${relations}\` to the options of \`${load.method}\``;
  }
  const [first, second] = load.call.arguments;
  const where = load.via === "manager" ? second : first;
  const target = load.via === "manager" && first !== undefined ? `${oneLine(first)}, ` : "";
  const condition = where === undefined ? "…" : oneLine(where);
  return `load it: \`${withOptions}(${target}{ where: ${condition}, ${relations} })\``;
}

/** A read of a relation property: `user.orders`, not written to and not `user.orders?.…`. */
type Read = { access: ts.PropertyAccessExpression; relation: Relation };

function isWritten(access: ts.PropertyAccessExpression): boolean {
  let outer: ts.Node = access;
  while (ts.isParenthesizedExpression(outer.parent)) outer = outer.parent;
  const parent = outer.parent;
  return (
    ts.isBinaryExpression(parent) &&
    parent.left === outer &&
    parent.operatorToken.kind === ts.SyntaxKind.EqualsToken
  );
}

/** The relation reads of a variable after `from`, the first of each relation, in source order. */
function readsOf(
  ctx: FileContext,
  scope: ts.Node,
  id: string,
  from: number,
  relations: ReadonlyMap<string, Relation>,
): Read[] {
  const reads: Read[] = [];
  const assigned = new Set<string>();
  const seen = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAccessExpression(node) &&
      node.getStart() >= from &&
      idOf(ctx, unwrapped(node.expression)) === id
    ) {
      const relation = relations.get(node.name.text);
      // `delete user.orders` reads nothing, and on a relation that was not loaded removes nothing.
      if (relation !== undefined && !ts.isDeleteExpression(node.parent)) {
        if (isWritten(node)) assigned.add(relation.property);
        else if (
          !assigned.has(relation.property) &&
          !seen.has(relation.property) &&
          !isOptionalRead(node)
        ) {
          seen.add(relation.property);
          reads.push({ access: node, relation });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(scope);
  return reads;
}

/** `user.orders?.length`: the code handles a relation that is not there. */
function isOptionalRead(access: ts.PropertyAccessExpression): boolean {
  const parent = access.parent;
  return (
    (ts.isPropertyAccessExpression(parent) ||
      ts.isElementAccessExpression(parent) ||
      ts.isCallExpression(parent)) &&
    parent.expression === access &&
    parent.questionDotToken !== undefined
  );
}

/** The relations whose read can be judged: not lazy, not optional. */
function judged(relations: ReadonlyMap<string, Relation>): Map<string, Relation> {
  return new Map([...relations].filter(([, relation]) => !relation.lazy && !relation.optional));
}

function checkLoaded(ctx: FileContext, value: Loaded, flows: readonly Flow[]): void {
  const cls = entityClassOf(ctx, value.binding, false);
  if (cls === undefined) return;
  const relations = judged(relationsOf(ctx, cls));
  if (relations.size === 0) return;
  const loading = loadingOf(ctx, value.load, flows);
  const from = value.list === undefined ? value.binding.getEnd() : value.binding.getStart();
  for (const read of readsOf(ctx, value.visible, value.id, from, relations)) {
    const property = read.relation.property;
    const text = `${value.name}.${property}`;
    if (loading.kind === "unread") {
      ctx.unknown({
        message: `not checked: whether \`${text}\` is loaded: ${loading.why}`,
        hint: loading.hint(value.name, property),
        node: read.access,
      });
      continue;
    }
    if (loading.all || loading.names.has(property)) continue;
    if (loading.eager && read.relation.eager === true) continue;
    if (loading.eager && read.relation.eager === "unread") {
      ctx.unknown({
        message: `not checked: whether \`${text}\` is loaded: the options of its relation decorator are not an object literal`,
        hint: "write the relation's options as an object literal",
        node: read.access,
      });
      continue;
    }
    ctx.report({
      message: `\`${text}\` is read but \`${value.load.method}\` did not load \`${property}\`, so it is \`undefined\``,
      hint: loadHint(ctx, value.load, loading.alias, property),
      node: read.access,
      related: [{ node: value.load.call, message: `\`${value.name}\` is loaded here` }],
    });
  }
}

/** Values of another function: a parameter, or a variable a project function returned. */
function fromAnotherFunction(ctx: FileContext, node: ts.Identifier): boolean {
  const declared = declaredAs(ctx.types, node);
  if (declared.kind !== "own") return false;
  const declaration = declared.node;
  if (ts.isParameter(declaration)) {
    const fn = declaration.parent;
    // A callback's element (`users.map((user) => …)`) is followed from its list instead.
    return (
      !(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) || !ts.isCallExpression(fn.parent)
    );
  }
  if (!ts.isVariableDeclaration(declaration) || declaration.initializer === undefined) return false;
  const value = unwrapped(declaration.initializer);
  return ts.isCallExpression(value) && typeormCall(ctx, value) === undefined;
}

/** Relation reads on values that come from another function: "not checked". */
function checkOthers(ctx: FileContext, followed: ReadonlySet<string>): void {
  const reported = new Set<string>();
  const relationsByClass = new Map<ts.ClassDeclaration, Map<string, Relation>>();
  const relationsFor = (cls: ts.ClassDeclaration): Map<string, Relation> => {
    let found = relationsByClass.get(cls);
    if (found === undefined) {
      found = judged(relationsOf(ctx, cls));
      relationsByClass.set(cls, found);
    }
    return found;
  };
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node)) {
      const target = unwrapped(node.expression);
      const id = idOf(ctx, target);
      if (
        id !== undefined &&
        ts.isIdentifier(target) &&
        !followed.has(id) &&
        !isWritten(node) &&
        !isOptionalRead(node) &&
        !reported.has(`${id}.${node.name.text}`) &&
        // Cheapest first: the declaration, then the type.
        fromAnotherFunction(ctx, target)
      ) {
        // Only a value typed as the entity itself: `User & { orders: Order[] }` states its loads.
        const cls = entityClassOf(ctx, target, false, true);
        const relation = cls === undefined ? undefined : relationsFor(cls).get(node.name.text);
        if (cls !== undefined && relation !== undefined && relation.eager !== true) {
          reported.add(`${id}.${node.name.text}`);
          ctx.unknown({
            message: `not checked: whether \`${target.text}.${relation.property}\` is loaded: \`${target.text}\` comes from another function`,
            hint: `load it in the function that reads it, with \`relations: { ${relation.property}: true }\``,
            node,
          });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ctx.sourceFile);
}

const EXPLAIN = `# typeorm/relation-not-loaded

\`findOneByOrFail\` does not load \`orders\`, so \`orderCount\` reads \`length\` of \`undefined\` and throws.

\`\`\`ts example-bad
import { Entity, ManyToOne, OneToMany, PrimaryGeneratedColumn, Repository } from "typeorm";

@Entity()
export class User {
  @PrimaryGeneratedColumn()
  id!: number;

  @OneToMany(() => Order, (order) => order.user)
  orders!: Order[];
}

@Entity()
export class Order {
  @PrimaryGeneratedColumn()
  id!: number;

  @ManyToOne(() => User, (user) => user.orders)
  user!: User;
}

export async function orderCount(users: Repository<User>, id: number) {
  const user = await users.findOneByOrFail({ id });
  return user.orders.length;
}
\`\`\`

Load the relation with the entity:

\`\`\`ts example-good
import { Entity, ManyToOne, OneToMany, PrimaryGeneratedColumn, Repository } from "typeorm";

@Entity()
export class User {
  @PrimaryGeneratedColumn()
  id!: number;

  @OneToMany(() => Order, (order) => order.user)
  orders!: Order[];
}

@Entity()
export class Order {
  @PrimaryGeneratedColumn()
  id!: number;

  @ManyToOne(() => User, (user) => user.orders)
  user!: User;
}

export async function orderCount(users: Repository<User>, id: number) {
  const user = await users.findOneOrFail({ where: { id }, relations: { orders: true } });
  return user.orders.length;
}
\`\`\`

The fix line follows the load: \`findOneBy({ id })\` becomes \`findOne({ where: { id }, relations: { orders: true } })\`, a \`find\` or \`findOne\` gets \`relations\` in its options, and a query builder gets \`.leftJoinAndSelect("user.orders", "orders")\`.

There is no quick fix: loading a relation adds a join, and some reads are better served by a count.

## Why it matters

TypeORM loads a relation only when the query asks for it, and TypeScript types the property as always there. Measured on TypeORM 0.3.17 with PostgreSQL 16: after \`findOneBy({ id })\`, \`user.orders\` was \`undefined\`; with \`relations: { orders: true }\` it held the 5 orders. An \`eager: true\` relation was loaded by \`findOneBy\` and \`find\`, and not by \`findOne\` with \`loadEagerRelations: false\` or by a query builder's \`getOne()\` (TypeORM's documentation: "If you use QueryBuilder eager relations are disabled").

It reads a variable that holds the result of \`find\`, \`findBy\`, \`findOne\`, \`findOneBy\` (and their \`OrFail\` forms) on a repository or an entity manager, or of a query builder's \`getOne()\` or \`getMany()\`, and each element of a loaded list in a \`for … of\` loop or an array callback. A relation counts as loaded when \`relations\` (an object or an array of names) or \`join\` names it, when a query builder joins it with \`leftJoinAndSelect\` or \`innerJoinAndSelect\`, or with \`leftJoin\` and \`addSelect\` of its alias, when a query builder maps it with \`leftJoinAndMapMany\` or \`leftJoinAndMapOne\` (and the inner forms), and when it is \`eager\` and the load is a \`find\` method. With \`loadRelationIds\` or \`loadAllRelationIds()\` every relation holds ids, and none is reported. A relation typed \`Promise<T>\` (lazy) or declared optional (\`orders?: Order[]\`) is not reported: TypeORM loads the first when it is awaited, and TypeScript reports a read of the second that does not handle \`undefined\`. A read with \`?.\` after the relation (\`user.orders?.length\`), a read after the property is assigned, and \`delete user.orders\`, are not reported.

On TypeORM 0.2, \`findOne(id)\` and \`findOne(conditions)\` take their options as the second argument: \`findOne(id)\` alone loads no relation but the eager ones, and the fix names them in an array, \`findOne(id, { relations: ["orders"] })\`.

The pack is experimental: its findings have not yet been measured on enough real projects.

## When it says “not checked”

- the options, \`relations\` or \`join\` are built outside the call, or the options are spread;
- the query builder is created in another function, passed to one, or a join or selection is not a string literal;
- the entity comes from another function: a parameter, or a project function's result. Load it in the function that reads the relation;
- the options of the relation's decorator are not an object literal, so \`eager\` cannot be read.

## What it does not catch

- entities held in a field (\`this.user\`), or read through a destructured variable;
- a relation read through another relation (\`user.orders[0].items\`);
- a \`let\` given another value after the load.

## Turn it on or off

\`\`\`ts
rules: { "typeorm/relation-not-loaded": "off" } // or "warning"
\`\`\`
`;

export const relationNotLoaded = defineRule({
  kind: "file",
  meta: {
    description:
      "A relation property read on an entity that the same function loaded without that relation (no `relations` entry or join, not `eager`): TypeORM leaves it `undefined`, though its type says it is there.",
    summary: "a relation read on an entity loaded without it, which is `undefined`",
    defaultSeverity: "error",
    tier: "core",
    group: "queries",
    explain: EXPLAIN,
  },
  check(ctx) {
    const flows = flowsOf(ctx);
    const values = loadedValues(ctx);
    for (const value of values) checkLoaded(ctx, value, flows);
    checkOthers(ctx, new Set(values.map((value) => value.id)));
  },
});
