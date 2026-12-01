import { defineRule } from "@stateward/core";
import ts from "@stateward/core/typescript";
import type { FileContext } from "@stateward/core";
import { flowsOf } from "./builders.js";
import {
  hasKey,
  lockMeets,
  lockOfBuilder,
  lockOfOptions,
  lockUnreadHint,
  lockUnreadWhy,
} from "./locks.js";
import type { Flow } from "./builders.js";
import type { LockRead } from "./locks.js";
import { entityClassOf, versionColumnOf } from "./entities.js";
import type { VersionColumn } from "./entities.js";
import {
  declaredAs,
  entityClassOfType,
  heldArgument,
  literalText,
  objectLiteralOf,
  onManager,
  onRepositoryOrManager,
  oneLine,
  typeormCall,
  unwrapped,
} from "./typeorm.js";
import type { TypeormCall } from "./typeorm.js";

const BUILDER_CONDITIONS: ReadonlySet<string> = new Set([
  "where",
  "andWhere",
  "orWhere",
  "whereInIds",
  "andWhereInIds",
  "orWhereInIds",
]);

const SAVE_FIX =
  'update with the version in the condition: `.where("version = :version", { version })`, and treat 0 affected rows as a conflict; or load it with `lock: { mode: "pessimistic_write" }` in a transaction';
const UPDATE_FIX =
  'add the version to the condition: `.where("version = :version", { version })`, and treat 0 affected rows as a conflict';

/** An entity class with a version column, by the name its type prints. */
type Versioned = { name: string; version: VersionColumn };

/** Where the entity a `save` writes comes from, as far as the function shows. */
type Origin =
  | {
      kind: "loaded";
      load: ts.CallExpression;
      locked: boolean | "unread";
      /** Why the lock is not read, when it is not, and the fix. */
      lockWhy: string;
      lockHint: string;
      /** Loaded with an optimistic lock: the version is compared at the load only. */
      optimistic: boolean;
      /** What `preload({ id, ...dto })` applies to the row it loads: `dto`. */
      applied: ts.Expression[];
    }
  | { kind: "new" }
  /** Not an entity the function loads or creates: a literal, an array. Not this rule's case. */
  | { kind: "other" }
  | { kind: "unread"; why: string };

/** The spread sources of `preload({ id, ...dto })`: what the client sent. */
function spreadsOf(ctx: FileContext, argument: ts.Expression | undefined): ts.Expression[] {
  const object = argument === undefined ? undefined : objectLiteralOf(ctx.types, argument);
  if (object === undefined) return argument === undefined ? [] : [unwrapped(argument)];
  return object.properties.flatMap((property) =>
    ts.isSpreadAssignment(property) ? [unwrapped(property.expression)] : [],
  );
}

const ANOTHER_FUNCTION = "comes from another function";
const LOCK_LITERAL = "write the options of the load as an object literal";

function isOptimistic(read: LockRead): boolean {
  return read.kind === "mode" && read.mode === "optimistic";
}

/** What the initializer of the saved variable is: a load, a new entity, or code not read. */
function originOfValue(ctx: FileContext, value: ts.Expression): Origin {
  const bare = unwrapped(value);
  if (ts.isNewExpression(bare)) return { kind: "new" };
  if (ts.isObjectLiteralExpression(bare) || ts.isArrayLiteralExpression(bare)) {
    return { kind: "other" };
  }
  if (!ts.isCallExpression(bare)) return { kind: "unread", why: ANOTHER_FUNCTION };
  const found = typeormCall(ctx, bare);
  if (found === undefined) return { kind: "unread", why: ANOTHER_FUNCTION };
  if (found.method === "create" && onRepositoryOrManager(found)) return { kind: "new" };
  if (found.method === "preload" && onRepositoryOrManager(found)) {
    const entityLike = bare.arguments[onManager(found) ? 1 : 0];
    return {
      kind: "loaded",
      load: bare,
      locked: false,
      lockWhy: "",
      lockHint: LOCK_LITERAL,
      optimistic: false,
      applied: spreadsOf(ctx, entityLike),
    };
  }
  const fact = found.fact;
  if (fact?.effect === "load" && fact.returns === "entity" && onRepositoryOrManager(found)) {
    if (fact.argument !== undefined) {
      const held = heldArgument(found);
      const lock = lockOfOptions(ctx, held?.holds === "options" ? held.node : undefined);
      return {
        kind: "loaded",
        load: bare,
        locked: lockMeets(lock, "heldForWrite"),
        lockWhy: lockUnreadWhy(lock),
        lockHint: lockUnreadHint(lock, LOCK_LITERAL),
        optimistic: isOptimistic(lock),
        applied: [],
      };
    }
  }
  if (
    fact?.effect === "load" &&
    fact.returns === "entity" &&
    found.owner === "SelectQueryBuilder"
  ) {
    const lock = lockOfBuilder(ctx, bare);
    return {
      kind: "loaded",
      load: bare,
      locked: lockMeets(lock, "heldForWrite"),
      lockWhy: lockUnreadWhy(lock),
      lockHint: lockUnreadHint(lock, LOCK_LITERAL),
      optimistic: isOptimistic(lock),
      applied: [],
    };
  }
  return { kind: "unread", why: `comes from \`${oneLine(found.receiver)}.${found.method}(…)\`` };
}

/** The nearest function, or the file: where a variable is followed. */
function scopeOf(node: ts.Node): ts.Node {
  return ts.findAncestor(node.parent, ts.isFunctionLike) ?? node.getSourceFile();
}

/** Whether `node` names the variable `id`. */
function names(ctx: FileContext, node: ts.Node, id: string): boolean {
  return ts.isIdentifier(node) && ctx.types.symbolAt(node)?.id === id;
}

/** The variable a property access, element access or the name itself is rooted at. */
function rootOf(node: ts.Expression): ts.Expression {
  let current = unwrapped(node);
  while (ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current)) {
    current = unwrapped(current.expression);
  }
  return current;
}

const ASSIGNMENTS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.EqualsToken,
  ts.SyntaxKind.PlusEqualsToken,
  ts.SyntaxKind.MinusEqualsToken,
  ts.SyntaxKind.AsteriskEqualsToken,
  ts.SyntaxKind.SlashEqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.AmpersandAmpersandEqualsToken,
]);

const COMPARISONS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.GreaterThanToken,
]);

/** How the code between the load and the save treats the entity. */
type Changes = {
  changed: boolean;
  /** The variable is given a new value: what is saved may not be what was loaded. */
  reassigned: boolean;
  /** Project functions it is passed to, which may change it: `applyDto(order, dto)`. */
  passedTo: string[];
  /** What `merge(order, dto)` and `Object.assign(order, dto)` apply to it: `dto`. */
  applied: ts.Expression[];
};

/** Whether `target` is a property of the variable `id`: `order.status` in `order.status = "paid"`. */
function writesProperty(ctx: FileContext, target: ts.Expression, id: string): boolean {
  const bare = unwrapped(target);
  if (!ts.isPropertyAccessExpression(bare) && !ts.isElementAccessExpression(bare)) return false;
  return names(ctx, rootOf(bare), id);
}

function nameOf(callee: ts.Expression): ts.Node {
  return ts.isPropertyAccessExpression(callee) ? callee.name : callee;
}

function isObjectAssign(callee: ts.Expression): boolean {
  return (
    ts.isPropertyAccessExpression(callee) &&
    ts.isIdentifier(callee.expression) &&
    callee.expression.text === "Object" &&
    callee.name.text === "assign"
  );
}

function readCall(ctx: FileContext, node: ts.CallExpression, id: string, out: Changes): void {
  const found = typeormCall(ctx, node);
  const [first, ...rest] = node.arguments;
  // `merge(order, dto)` on a repository; `merge(Order, order, dto)` on a manager.
  const mergeTarget = found?.method === "merge" ? (onManager(found) ? rest[0] : first) : undefined;
  const target = isObjectAssign(node.expression) ? first : mergeTarget;
  if (target !== undefined && names(ctx, unwrapped(target), id)) {
    out.changed = true;
    const after = node.arguments.slice(node.arguments.indexOf(target) + 1);
    out.applied.push(...after.map((argument) => unwrapped(argument)));
    return;
  }
  if (!node.arguments.some((argument) => names(ctx, unwrapped(argument), id))) return;
  if (found === undefined && declaredAs(ctx.types, nameOf(node.expression)).kind === "own") {
    out.passedTo.push(oneLine(node.expression));
  }
}

function changesBetween(
  ctx: FileContext,
  scope: ts.Node,
  id: string,
  from: number,
  to: number,
): Changes {
  const out: Changes = { changed: false, reassigned: false, passedTo: [], applied: [] };
  const visit = (node: ts.Node): void => {
    if (node.getEnd() <= from || node.getStart() >= to) return;
    if (ts.isBinaryExpression(node) && ASSIGNMENTS.has(node.operatorToken.kind)) {
      if (writesProperty(ctx, node.left, id)) out.changed = true;
      else if (names(ctx, unwrapped(node.left), id)) out.reassigned = true;
    }
    if (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken ||
        node.operator === ts.SyntaxKind.MinusMinusToken) &&
      writesProperty(ctx, node.operand, id)
    ) {
      out.changed = true;
    }
    if (ts.isCallExpression(node)) readCall(ctx, node, id, out);
    ts.forEachChild(node, visit);
  };
  visit(scope);
  return out;
}

/**
 * Whether the function compares the version before `before`: `order.version !== dto.version`,
 * with the entity's or a source's version property on one side.
 */
function comparesVersion(
  ctx: FileContext,
  scope: ts.Node,
  property: string,
  roots: readonly string[],
  before: number,
): boolean {
  let found = false;
  const isVersion = (node: ts.Expression): boolean => {
    const bare = unwrapped(node);
    if (!ts.isPropertyAccessExpression(bare) || bare.name.text !== property) return false;
    const root = rootOf(bare);
    const id = ctx.types.symbolAt(root)?.id;
    return id !== undefined && roots.includes(id);
  };
  const visit = (node: ts.Node): void => {
    if (found || node.getStart() >= before) return;
    if (
      ts.isBinaryExpression(node) &&
      COMPARISONS.has(node.operatorToken.kind) &&
      (isVersion(node.left) || isVersion(node.right))
    ) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(scope);
  return found;
}

/** An entity class with its version column; undefined when it has none. */
function versioned(
  ctx: FileContext,
  declaration: ts.ClassDeclaration | undefined,
): Versioned | "unread" | undefined {
  const name = declaration?.name?.text;
  if (declaration === undefined || name === undefined) return undefined;
  const read = versionColumnOf(ctx, declaration);
  if (read.kind === "unread") return "unread";
  return read.version === undefined ? undefined : { name, version: read.version };
}

/** The versioned entity a value holds, read from its type's symbol: `Order`, `Order | null`. */
function versionedValue(ctx: FileContext, value: ts.Expression): Versioned | "unread" | undefined {
  return versioned(ctx, entityClassOf(ctx, value, false));
}

/** The entity class of the project an argument names: `Order` in `manager.update(Order, …)`. */
function classArgument(
  ctx: FileContext,
  node: ts.Expression | undefined,
): ts.ClassDeclaration | undefined {
  if (node === undefined) return undefined;
  const declared = declaredAs(ctx.types, unwrapped(node));
  return declared.kind === "own" && ts.isClassDeclaration(declared.node)
    ? declared.node
    : undefined;
}

/** The entity argument of a `save`: `save(order)`, `manager.save(order)`, `manager.save(Order, order)`. */
function savedArgument(ctx: FileContext, found: TypeormCall): ts.Expression | undefined {
  const [first, second] = found.call.arguments;
  if (first === undefined) return undefined;
  if (onManager(found) && second !== undefined) {
    if (classArgument(ctx, first) !== undefined) return second;
    if (literalText(unwrapped(first)) !== undefined) return second;
  }
  return first;
}

function methodName(found: TypeormCall): ts.Node {
  const callee = found.call.expression;
  return ts.isPropertyAccessExpression(callee) ? callee.name : callee;
}

/** The hint of a save: names the client's version when what is applied has one. */
function saveHint(ctx: FileContext, applied: readonly ts.Expression[], property: string): string {
  for (const source of applied) {
    const keys = ctx.types.propertyKeysOf(source);
    const has =
      typeof keys === "object" &&
      (keys.required.includes(property) || keys.optional.includes(property));
    if (!has) continue;
    const version = `${oneLine(source)}.${property}`;
    return `\`${version}\` is never compared: update with \`.andWhere("${property} = :${property}", { ${property}: ${version} })\` and treat 0 affected rows as a conflict`;
  }
  return SAVE_FIX;
}

function checkSave(ctx: FileContext, found: TypeormCall): void {
  if (found.method !== "save" || !onRepositoryOrManager(found)) return;
  const argument = savedArgument(ctx, found);
  if (argument === undefined) return;
  const bare = unwrapped(argument);
  const entity = versionedValue(ctx, bare);
  if (entity === undefined) return;
  const saved = oneLine(bare);
  const call = `save(${saved})`;
  const at = methodName(found);
  const scope = scopeOf(found.call);
  const unread = (why: string, hint: string): void => {
    ctx.unknown({
      message: `not checked: whether \`${call}\` overwrites newer changes: ${why}`,
      hint,
      node: at,
    });
  };
  if (entity === "unread") {
    unread(
      `a class \`${saved}\` extends is not in the project`,
      "declare the entity's base classes in the project",
    );
    return;
  }
  if (ts.isObjectLiteralExpression(bare) || ts.isArrayLiteralExpression(bare)) return;
  const property = entity.version.property;
  const statedHint = `update it with the version in the condition: \`.andWhere("${property} = :${property}", { ${property} })\`, and treat 0 affected rows as a conflict`;
  const rootId = ctx.types.symbolAt(rootOf(bare))?.id;
  if (
    rootId !== undefined &&
    comparesVersion(ctx, scope, property, [rootId], found.call.getStart())
  ) {
    return;
  }
  const declared = ts.isIdentifier(bare) ? declaredAs(ctx.types, bare) : undefined;
  const symbol = ctx.types.symbolAt(bare);
  if (
    declared?.kind !== "own" ||
    symbol === undefined ||
    !ts.isVariableDeclaration(declared.node) ||
    declared.node.initializer === undefined ||
    scopeOf(declared.node) !== scope
  ) {
    unread(`\`${saved}\` ${ANOTHER_FUNCTION}`, statedHint);
    return;
  }
  const origin = originOfValue(ctx, declared.node.initializer);
  if (origin.kind === "new" || origin.kind === "other") return;
  if (origin.kind === "unread") {
    unread(`\`${saved}\` ${origin.why}`, statedHint);
    return;
  }
  if (origin.locked === true) return;
  const changes = changesBetween(
    ctx,
    scope,
    symbol.id,
    declared.node.getEnd(),
    found.call.getStart(),
  );
  if (changes.reassigned) {
    unread(`\`${saved}\` is given another value before the save`, statedHint);
    return;
  }
  const applied = [...origin.applied, ...changes.applied];
  const changed = changes.changed || origin.applied.length > 0;
  const sourceIds = applied.flatMap((source) => {
    const id = ctx.types.symbolAt(rootOf(source))?.id;
    return id === undefined ? [] : [id];
  });
  if (comparesVersion(ctx, scope, property, sourceIds, found.call.getStart())) return;
  if (origin.locked === "unread") {
    if (changed || changes.passedTo.length > 0) {
      unread(
        `the \`lock\` of \`${oneLine(origin.load.expression)}(…)\` ${origin.lockWhy}`,
        origin.lockHint,
      );
    }
    return;
  }
  if (!changed) {
    const [first] = changes.passedTo;
    if (first !== undefined) {
      unread(`\`${saved}\` is passed to \`${first}\`, which may change it`, SAVE_FIX);
    }
    return;
  }
  ctx.report({
    message: `\`${call}\` ignores \`@VersionColumn\`, so a stale \`${saved}\` overwrites newer changes`,
    hint: saveHint(ctx, applied, property),
    node: at,
    related: [
      {
        node: origin.load,
        message: origin.optimistic
          ? `\`${saved}\` is loaded with an optimistic lock, which compares the version only here`
          : `\`${saved}\` is loaded without a version check`,
      },
    ],
  });
}

function updateHeadline(entity: string): string {
  return `\`update(…)\` on \`${entity}\` has no version condition, so it overwrites newer changes`;
}

/** `update(criteria, values)` on a repository, `update(Order, criteria, values)` on a manager. */
function checkUpdate(ctx: FileContext, found: TypeormCall): void {
  if (found.method !== "update" || !onRepositoryOrManager(found)) return;
  const [first, second] = found.call.arguments;
  const cls = onManager(found)
    ? classArgument(ctx, first)
    : entityClassOfType(ctx.types, found.receiver);
  const criteria = onManager(found) ? second : first;
  if (criteria === undefined) return;
  const entity = versioned(ctx, cls);
  if (entity === undefined || entity === "unread") return;
  const property = entity.version.property;
  const at = methodName(found);
  const object = objectLiteralOf(ctx.types, criteria);
  if (object !== undefined) {
    if (hasKey(object, property)) return;
    const written = object.properties.every(
      (p) =>
        (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) &&
        !ts.isComputedPropertyName(p.name),
    );
    if (!written) {
      ctx.unknown({
        message: `not checked: whether \`update(…)\` on \`${entity.name}\` compares the version: its condition is spread`,
        hint: `write \`${property}\` in the condition of the update`,
        node: at,
      });
      return;
    }
  } else {
    const keys = ctx.types.propertyKeysOf(unwrapped(criteria));
    if (keys === "generic" || (typeof keys === "object" && keys.optional.includes(property))) {
      ctx.unknown({
        message: `not checked: whether \`update(…)\` on \`${entity.name}\` compares the version: its condition is built outside the call`,
        hint: `write the condition as an object literal that includes \`${property}\``,
        node: at,
      });
      return;
    }
    if (typeof keys === "object" && keys.required.includes(property)) return;
  }
  ctx.report({ message: updateHeadline(entity.name), hint: UPDATE_FIX, node: at });
}

/** Whether a condition's text names the version column: `"order.version = :version"`. */
function namesColumn(text: string, version: VersionColumn): boolean {
  const names = [version.property, ...(version.column === undefined ? [] : [version.column])];
  return names.some((name) => new RegExp(`(^|[^\\w$])"?${name}"?([^\\w$]|$)`).test(text));
}

/** Query builders that `update(Order)` and set their conditions with `where`. */
function checkBuilderFlow(ctx: FileContext, flow: Flow): void {
  const steps = flow.segments.flatMap((segment) => segment.steps);
  steps.forEach((step, index) => {
    if (step.method !== "update" || step.builder !== "QueryBuilder") return;
    const named = classArgument(ctx, step.call.arguments[0]);
    const entity = versioned(ctx, named ?? entityClassOfType(ctx.types, step.call));
    if (entity === undefined || entity === "unread") return;
    let unread: ts.Node | undefined;
    for (const later of steps.slice(index + 1)) {
      if (!BUILDER_CONDITIONS.has(later.method)) continue;
      const argument = later.call.arguments[0];
      const bare = argument === undefined ? undefined : unwrapped(argument);
      const text = literalText(bare);
      if (text !== undefined) {
        if (namesColumn(text, entity.version)) return;
        continue;
      }
      if (bare !== undefined && ts.isObjectLiteralExpression(bare)) {
        if (hasKey(bare, entity.version.property)) return;
        continue;
      }
      unread ??= argument ?? later.name;
    }
    const escape = flow.escapes[0];
    if (unread !== undefined || escape !== undefined) {
      ctx.unknown({
        message: `not checked: whether \`update(…)\` on \`${entity.name}\` compares the version: ${
          unread === undefined
            ? `the builder is passed to \`${escape?.callee ?? ""}\``
            : "a condition is not a string literal"
        }`,
        hint: 'write the version condition in the chain: `.andWhere("version = :version", { version })`',
        node: step.name,
      });
      return;
    }
    ctx.report({ message: updateHeadline(entity.name), hint: UPDATE_FIX, node: step.name });
  });
}

const EXPLAIN = `# typeorm/write-ignores-version-column

Two requests that load the same order both save it, and the second save ignores the version the first one wrote.

\`\`\`ts example-bad
import { Column, Entity, PrimaryGeneratedColumn, Repository, VersionColumn } from "typeorm";

@Entity()
export class Order {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "text" })
  status!: string;

  @VersionColumn()
  version!: number;
}

export async function markPaid(orders: Repository<Order>, id: number) {
  const order = await orders.findOneByOrFail({ id });
  order.status = "paid";
  return orders.save(order);
}
\`\`\`

Update with the version in the condition, so the database compares it in the same statement:

\`\`\`ts example-good
import { Column, Entity, PrimaryGeneratedColumn, Repository, VersionColumn } from "typeorm";

@Entity()
export class Order {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "text" })
  status!: string;

  @VersionColumn()
  version!: number;
}

export async function markPaid(orders: Repository<Order>, id: number, version: number) {
  const result = await orders
    .createQueryBuilder()
    .update(Order)
    .set({ status: "paid" })
    .where("id = :id", { id })
    .andWhere("version = :version", { version })
    .execute();
  if (result.affected === 0) throw new Error("the order changed since it was read");
}
\`\`\`

There is no quick fix: take the expected version from the request, or from the row read earlier. Loading the row with \`lock: { mode: "pessimistic_write" }\` in a transaction is the other fix.

## Why it matters

\`@VersionColumn\` declares optimistic locking, but TypeORM's \`save\` and \`update\` do not use it: the \`UPDATE\` they send has no version condition. TypeORM issue 2848 ("Optimistic Locking doesn't work for update") was closed as not planned. Measured on TypeORM 0.3.17 and 1.1.3 with PostgreSQL 16: two copies of a row were loaded; the first \`save\` wrote its change and version 2; the second, stale \`save\` sent \`UPDATE … SET "n" = $1, "version" = $2 WHERE "id" = $4\` with version 1, overwrote the first change and set the version back to 1. \`.andWhere("version = :version", { version })\` updated 0 rows for the stale copy.

A load with \`lock: { mode: "optimistic", version }\` does not make the save safe: TypeORM compares the version once, when the row is loaded. Measured with TypeORM 0.3.17 and 1.1.3 on PostgreSQL 16: two requests loaded the same row with the same expected version, both loads passed, both saves ran, and the second overwrote the first and set the version back. Such a save is reported too.

It reads, on a repository or an entity manager recognised by its declaration in \`typeorm\`, for an entity whose class (or a class it extends) has \`@VersionColumn\`:

- \`save\` of a variable loaded in the same function with \`findOne\`, \`findOneBy\`, \`findOneOrFail\`, \`findOneByOrFail\` or a query builder's \`getOne()\`, then changed: a property assigned, \`Object.assign(order, dto)\` or \`merge(order, dto)\`; and of \`preload({ id, ...dto })\`. When what is applied has a \`version\` field, the fix names it;
- \`update(criteria, values)\` whose criteria have no version, and a query builder's \`update(Order)\` whose conditions do not name the version column.

Not reported: a load with a pessimistic write lock (the row is held until the transaction ends); a function that compares the version before the save (\`if (order.version !== dto.version) throw …\`); an entity created in the function with \`create\` or \`new\`.

The pack is experimental: its findings have not yet been measured on enough real projects.

## When it says “not checked”

- the saved entity comes from another function: a parameter, a field, a function's result. Save it with the version in the condition of the update;
- it is passed to a function of the project before the save, which may change it;
- the variable is given another value before the save;
- the \`lock\` of the load is not an object literal, or its mode is not one TypeORM declares;
- the condition of an \`update\` is spread, built outside the call, or not a string literal; a query builder is passed to a function;
- a class the entity extends is not in the project.

## What it does not catch

- \`save\` of an object literal (\`save({ id, status })\`), which also updates without a version check;
- \`upsert\`, \`increment\` and \`decrement\`;
- static methods of \`BaseEntity\` (\`order.save()\`).

## Turn it on or off

\`\`\`ts
rules: { "typeorm/write-ignores-version-column": "off" } // or "warning"
\`\`\`
`;

export const writeIgnoresVersionColumn = defineRule({
  kind: "file",
  meta: {
    description:
      "A write to an entity with `@VersionColumn` that does not compare the version: a `save` of an entity loaded and changed without a pessimistic write lock, or an `update` whose condition has no version. A stale copy then overwrites newer changes.",
    summary: "a write to a versioned entity that does not compare its `@VersionColumn`",
    defaultSeverity: "error",
    tier: "core",
    group: "queries",
    explain: EXPLAIN,
  },
  check(ctx) {
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        const found = typeormCall(ctx, node);
        if (found !== undefined) {
          checkSave(ctx, found);
          checkUpdate(ctx, found);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(ctx.sourceFile);
    for (const flow of flowsOf(ctx)) checkBuilderFlow(ctx, flow);
  },
});
