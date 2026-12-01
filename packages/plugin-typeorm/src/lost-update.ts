import { defineRule } from "@stateward/core";
import ts from "@stateward/core/typescript";
import type { FileContext } from "@stateward/core";
import { entityClassOf, readEntity } from "./entities.js";
import { idOf, loadedValues } from "./loads.js";
import type { Load, Loaded } from "./loads.js";
import { lockMeets, lockOfBuilder, lockOfOptions, lockUnreadHint, lockUnreadWhy } from "./locks.js";
import type { LockRead } from "./locks.js";
import {
  declaredAs,
  entityText,
  heldArgument,
  literalText,
  onManager,
  onRepositoryOrManager,
  oneLine,
  typeormCall,
  unwrapped,
  withExample,
} from "./typeorm.js";

/** The property a project marker names its last-write-wins columns in: `LastWriteWins<"views">`. */
const MARKER = "__lastWriteWins";

/** Assignments that compute the new value from the old one: `+=`, `-=`, `*=` and the like. */
const COMPOUND: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.PlusEqualsToken,
  ts.SyntaxKind.MinusEqualsToken,
  ts.SyntaxKind.AsteriskEqualsToken,
  ts.SyntaxKind.SlashEqualsToken,
  ts.SyntaxKind.PercentEqualsToken,
  ts.SyntaxKind.AsteriskAsteriskEqualsToken,
]);

/** Array methods that change the array in place, from its old elements. */
const IN_PLACE: ReadonlySet<string> = new Set(["push", "unshift", "splice"]);

/** The lock a load takes, read from its find options or its query builder chain. */
function lockOf(ctx: FileContext, load: Load): LockRead {
  if (load.via === "builder") return lockOfBuilder(ctx, load.call);
  const held = heldArgument(load.found);
  return held?.holds === "options" ? lockOfOptions(ctx, held.node) : { kind: "none" };
}

/** `account.balance`, when `node` is that property of the variable `id`. */
function propertyOfVariable(
  ctx: FileContext,
  node: ts.Expression,
  id: string,
): ts.PropertyAccessExpression | undefined {
  const bare = unwrapped(node);
  return ts.isPropertyAccessExpression(bare) && idOf(ctx, unwrapped(bare.expression)) === id
    ? bare
    : undefined;
}

/** Whether `node` reads the property `name` of the variable `id`. */
function readsProperty(ctx: FileContext, node: ts.Node, id: string, name: string): boolean {
  let found = false;
  const visit = (child: ts.Node): void => {
    if (found) return;
    if (ts.isPropertyAccessExpression(child) && child.name.text === name) {
      if (idOf(ctx, unwrapped(child.expression)) === id) {
        found = true;
        return;
      }
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

/**
 * A change of a column computed from its loaded value: `account.balance += amount`. `numeric`
 * when one `increment` or `decrement` can make it: `+=`, `-=`, `++`, `--` or `x.c = x.c ± n` on
 * a number column.
 */
type Change = { target: ts.PropertyAccessExpression; column: string; numeric: boolean };

const ADDS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.PlusEqualsToken,
  ts.SyntaxKind.MinusEqualsToken,
]);

/** `x.c + n`, `x.c - n` or `n + x.c`: the old value of the column plus or minus a number. */
function addsTo(ctx: FileContext, value: ts.Expression, id: string, column: string): boolean {
  if (!ts.isBinaryExpression(value)) return false;
  const kind = value.operatorToken.kind;
  const isColumn = (side: ts.Expression): boolean =>
    propertyOfVariable(ctx, side, id)?.name.text === column;
  if (kind === ts.SyntaxKind.PlusToken) {
    return (
      (isColumn(value.left) && ctx.types.isNumber(value.right)) ||
      (isColumn(value.right) && ctx.types.isNumber(value.left))
    );
  }
  return (
    kind === ts.SyntaxKind.MinusToken && isColumn(value.left) && ctx.types.isNumber(value.right)
  );
}

/** The change `node` makes to a property of `id` from its old value, if it is one. */
function changeAt(ctx: FileContext, node: ts.Node, id: string): Change | undefined {
  if (ts.isBinaryExpression(node)) {
    const target = propertyOfVariable(ctx, node.left, id);
    if (target === undefined) return undefined;
    const column = target.name.text;
    const isNumber = ctx.types.isNumber(target);
    const kind = node.operatorToken.kind;
    if (COMPOUND.has(kind)) return { target, column, numeric: isNumber && ADDS.has(kind) };
    if (kind !== ts.SyntaxKind.EqualsToken) return undefined;
    const value = unwrapped(node.right);
    if (propertyOfVariable(ctx, value, id)?.name.text === column) return undefined;
    if (!readsProperty(ctx, value, id, column)) return undefined;
    return { target, column, numeric: isNumber && addsTo(ctx, value, id, column) };
  }
  if (
    (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
    (node.operator === ts.SyntaxKind.PlusPlusToken ||
      node.operator === ts.SyntaxKind.MinusMinusToken)
  ) {
    const target = propertyOfVariable(ctx, node.operand, id);
    return target === undefined
      ? undefined
      : { target, column: target.name.text, numeric: ctx.types.isNumber(target) };
  }
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    if (!IN_PLACE.has(node.expression.name.text)) return undefined;
    const target = propertyOfVariable(ctx, node.expression.expression, id);
    return target === undefined ? undefined : { target, column: target.name.text, numeric: false };
  }
  return undefined;
}

/** The entity argument of a `save`: `save(order)`, `manager.save(order)`, `manager.save(Order, order)`. */
function savedArgument(ctx: FileContext, call: ts.CallExpression, onManager: boolean) {
  const [first, second] = call.arguments;
  if (first === undefined || !onManager || second === undefined) return first;
  const bare = unwrapped(first);
  const declared = declaredAs(ctx.types, bare);
  const names =
    literalText(bare) !== undefined ||
    (declared.kind === "own" && ts.isClassDeclaration(declared.node));
  return names ? second : first;
}

/** The `save` calls of a scope after `from` that save one of `ids`: the method name of each. */
function savesOf(ctx: FileContext, scope: ts.Node, ids: readonly string[]): ts.Node[] {
  const saves: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const found = typeormCall(ctx, node);
      if (found?.method === "save" && onRepositoryOrManager(found)) {
        const argument = savedArgument(ctx, node, onManager(found));
        const id = argument === undefined ? undefined : idOf(ctx, unwrapped(argument));
        if (
          id !== undefined &&
          ids.includes(id) &&
          ts.isPropertyAccessExpression(node.expression)
        ) {
          saves.push(node.expression.name);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(scope);
  return saves;
}

/** The columns an entity class declares last-write-wins for, through the marker; undefined without one. */
function lastWriteWins(ctx: FileContext, cls: ts.ClassDeclaration): Set<string> | undefined {
  let names: Set<string> | undefined;
  for (const clause of cls.heritageClauses ?? []) {
    for (const written of clause.types) {
      const tags = ctx.types.markerValuesOf(written, MARKER);
      if (tags === undefined) continue;
      names ??= new Set();
      if (tags === "not-finite") continue;
      for (const tag of tags) if (typeof tag.value === "string") names.add(tag.value);
    }
  }
  return names;
}

/** The isolation levels under which PostgreSQL aborts the second writer of a row (error 40001). */
const STRICT_ISOLATION: ReadonlySet<string> = new Set(["REPEATABLE READ", "SERIALIZABLE"]);

/** Whether `node` runs in the callback of `transaction("SERIALIZABLE", …)` or `"REPEATABLE READ"`. */
function inStrictTransaction(ctx: FileContext, node: ts.Node): boolean {
  for (let current = node.parent; !ts.isSourceFile(current); current = current.parent) {
    if (!ts.isCallExpression(current)) continue;
    const found = typeormCall(ctx, current);
    if (found?.method !== "transaction") continue;
    const [isolation, callback] = current.arguments;
    const level = isolation === undefined ? undefined : literalText(unwrapped(isolation));
    if (level !== undefined && STRICT_ISOLATION.has(level) && callback !== undefined) {
      if (node.getStart() >= callback.getStart() && node.getEnd() <= callback.getEnd()) return true;
    }
  }
  return false;
}

function checkValue(ctx: FileContext, value: Loaded): void {
  if (value.list === undefined && value.load.many) return;
  if (inStrictTransaction(ctx, value.load.call)) return;
  const cls = entityClassOf(ctx, value.binding, false);
  if (cls === undefined) return;
  const changes: Change[] = [];
  const seen = new Set<string>();
  const from = value.binding.getEnd();
  const visit = (node: ts.Node): void => {
    if (node.getStart() >= from) {
      const change = changeAt(ctx, node, value.id);
      if (change !== undefined && !seen.has(change.column)) {
        seen.add(change.column);
        changes.push(change);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(value.visible);
  if (changes.length === 0) return;
  const ids = value.list === undefined ? [value.id] : [value.id, value.list.id];
  const saves = savesOf(ctx, value.scope, ids);
  const entity = readEntity(ctx, cls);
  const marked = lastWriteWins(ctx, cls);
  const lock = lockOf(ctx, value.load);
  const locked = lockMeets(lock, "blocksConcurrentSave");
  const optimistic = lock.kind === "mode" && lock.mode === "optimistic";
  /** A lock mode that holds the row but lets a concurrent request save it: `for_key_share`. */
  const weak = lock.kind === "mode" && !optimistic ? lock.mode : undefined;
  const entityName = entityText(cls.name?.text);
  for (const change of changes) {
    const save = saves.find((node) => node.getStart() > change.target.getEnd());
    if (save === undefined) continue;
    if (entity.kind === "read" && !entity.entity.columns.has(change.column)) continue;
    if (marked?.has(change.column) === true) continue;
    const text = `${value.name}.${change.column}`;
    if (entity.kind === "unread") {
      ctx.unknown({
        message: `not checked: whether \`${text}\` can lose an update: a class ${entityName} extends is not in the project, or its decorators are not literals`,
        hint: "declare the entity's base classes in the project, with literal decorator options",
        node: change.target,
      });
      continue;
    }
    if (locked === true) continue;
    if (locked === "unread") {
      ctx.unknown({
        message: `not checked: whether \`${text}\` can lose an update: the \`lock\` of \`${oneLine(value.load.call.expression)}(…)\` ${lockUnreadWhy(lock)}`,
        hint: lockUnreadHint(
          lock,
          'write `lock` as an object literal in the options of the load: `lock: { mode: "pessimistic_write" }`',
        ),
        node: change.target,
      });
      continue;
    }
    const code = [
      'findOne({ where, lock: { mode: "pessimistic_write" } }) // in a transaction',
      change.numeric
        ? `increment({ id }, "${change.column}", amount)`
        : `update({ id }, { ${change.column} })`,
      ...(marked === undefined
        ? [`implements LastWriteWins<"${change.column}"> // if the last write may win`]
        : []),
    ];
    ctx.report({
      message: optimistic
        ? `\`${text}\` is read, changed and saved under an optimistic lock, which compares the version only at the load, so a concurrent request can overwrite the update`
        : weak !== undefined
          ? `\`${text}\` is read, changed and saved under a \`${weak}\` lock, so a concurrent save can overwrite the update`
          : `\`${text}\` is read, changed and saved without a lock, so a concurrent request can overwrite the update`,
      hint: withExample("lock the row, or update in one statement", code),
      node: change.target,
      about: save,
      related: [
        {
          node: value.load.call,
          message: optimistic
            ? `\`${value.name}\` is loaded here; its version is compared only now`
            : weak !== undefined
              ? `\`${value.name}\` is loaded here with a \`${weak}\` lock`
              : `\`${value.name}\` is loaded here without a lock`,
        },
        { node: save, message: `${entityName} is saved here` },
      ],
    });
  }
}

const EXPLAIN = `# typeorm/lost-update

Two calls of \`deposit\` at the same time both read the old balance, and the second save keeps only its own amount.

\`\`\`ts example-bad
import { Column, Entity, PrimaryGeneratedColumn, Repository } from "typeorm";

@Entity()
export class Account {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "int" })
  balance!: number;
}

export async function deposit(accounts: Repository<Account>, id: number, amount: number) {
  const account = await accounts.findOneByOrFail({ id });
  account.balance += amount;
  return accounts.save(account);
}
\`\`\`

Update the column in one statement, or lock the row in a transaction:

\`\`\`ts example-good
import { Column, Entity, PrimaryGeneratedColumn, Repository } from "typeorm";

@Entity()
export class Account {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "int" })
  balance!: number;
}

export async function deposit(accounts: Repository<Account>, id: number, amount: number) {
  return accounts.increment({ id }, "balance", amount);
}
\`\`\`

The fix line offers \`increment\` when the change adds to or takes from a number (\`+=\`, \`-=\`, \`++\`, \`--\`, \`x.c = x.c + n\`); for other changes (an array, \`*=\`) it says to make the change in one \`UPDATE\` statement.

There is no quick fix: which of the two fits depends on what else the function does with the row.

When the last write may win (a view counter that can miss a count), declare it on the entity with a type the project owns, and the column is not reported:

\`\`\`ts
/** Columns where a concurrent save may overwrite another; stateward reads the property names. */
export type LastWriteWins<K extends string> = { readonly __lastWriteWins?: K } & object;

@Entity()
export class Article implements LastWriteWins<"viewCount"> {
  @Column({ type: "int" })
  viewCount!: number;
}
\`\`\`

The type adds nothing at run time. It is recognised by its property name, \`__lastWriteWins\`, whatever it is called, as an interface or a type. \`& object\` lets a class implement it: TypeScript rejects \`implements\` of a type whose only property is optional and that the class does not declare (error 2559).

## Why it matters

PostgreSQL runs each transaction at Read Committed by default, which does not stop two transactions from reading the same value and both writing a result computed from it. Measured on TypeORM 0.3.17 with PostgreSQL 16: two requests each read \`n = 0\` and saved \`n + 10\` and \`n + 5\`; the row ended at 5. With \`lock: { mode: "pessimistic_write" }\` (\`SELECT … FOR UPDATE\`) in a transaction it ended at 15, and \`increment\` sends one \`UPDATE … SET "n" = "n" + 1\` with no race.

A load with \`lock: { mode: "optimistic", version }\` is reported: TypeORM compares the version once, when the row is loaded, and the \`save\` sends no version condition. Measured with TypeORM 0.3.17 and 1.1.3 on PostgreSQL 16: two requests loaded the same row with the same expected version, both loads passed, both saves ran, and the second overwrote the first.

It reads a variable that holds the result of \`findOne\`, \`findOneBy\`, \`find\`, \`findBy\` (and the \`OrFail\` forms) on a repository or an entity manager, or of a query builder's \`getOne()\` or \`getMany()\`, and each element of a loaded list in a \`for … of\` loop or an array callback; then a column of it changed from its own value (\`+=\`, \`-=\`, \`++\`, \`--\`, \`x.c = x.c + 1\`, \`x.tags = [...x.tags, tag]\`, \`x.tags.push(tag)\`), then a \`save\` of it or of its list in the same function. A value not computed from the old one (\`account.name = dto.name\`) is not reported: a concurrent save of the same value sets the column to one of the two values sent, and neither is computed from a stale read.

Not reported: a load with \`lock: { mode: "pessimistic_write" }\` (or \`pessimistic_read\`, \`for_no_key_update\` and the other write modes) or \`setLock(…)\` with one of them. A \`for_key_share\` lock keeps only the key from changing, so a load under it is reported. Also not reported: columns listed in \`LastWriteWins\`; a load inside \`transaction("REPEATABLE READ", …)\` or \`transaction("SERIALIZABLE", …)\`, where PostgreSQL makes the second writer of the row fail with error 40001 instead of overwriting (measured: "could not serialize access due to concurrent update"). That error still needs a retry. A \`save\` of an entity with \`@VersionColumn\` that \`typeorm/write-ignores-version-column\` reports is reported once, by that rule.

The rule is an add-on: whether two requests can change the same row at once depends on the application, which the code does not show.

## When it says “not checked”

- the \`lock\` of the load is not an object literal, or its mode is not one TypeORM declares;
- a class the entity extends is not in the project, or its decorators are not literals.

## What it does not catch

- the old value read into another variable first (\`const old = account.balance\`);
- an entity from another function, or saved in another function;
- \`update(…)\` with a value computed from a read (\`update(id, { balance: account.balance + amount })\`);
- static methods of \`BaseEntity\` (\`Account.findOneBy\`, \`account.save()\`).

## Turn it on or off

\`\`\`ts
addons: ["typeorm/lost-update"]
\`\`\`
`;

export const lostUpdate = defineRule({
  kind: "file",
  meta: {
    description:
      "A column of an entity loaded without a lock, changed from its loaded value (`account.balance += amount`) and saved: a concurrent request that loaded the same row overwrites the change.",
    summary: "a column read, changed and saved without a lock, which a concurrent save overwrites",
    defaultSeverity: "warning",
    tier: "addon",
    addon: "lost-update",
    heuristic: true,
    group: "queries",
    yieldsTo: ["write-ignores-version-column"],
    explain: EXPLAIN,
  },
  check(ctx) {
    for (const value of loadedValues(ctx)) checkValue(ctx, value);
  },
});
