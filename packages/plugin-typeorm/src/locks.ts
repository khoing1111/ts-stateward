// The locks a load takes: `lock` in the options of `findOne`, or `setLock` on a query builder.
import ts from "@stateward/core/typescript";
import type { FileContext } from "@stateward/core";
import { LOCKS } from "./facts.js";
import { literalText, objectLiteralOf, propertyOf, typeormCall, unwrapped } from "./typeorm.js";

/** The lock a load takes: none, a mode as written, or one that is not read. */
export type LockRead = { kind: "none" } | { kind: "mode"; mode: string } | { kind: "unread" };

/** Which lock modes count: those that hold the row for writing, or those that block a concurrent save. */
export type LockNeed = "heldForWrite" | "blocksConcurrentSave";

/**
 * Whether the lock meets the need; "unread" for a lock not read or a mode the table does not
 * hold. The optimistic lock meets neither: it compares the version once, at the load, and two
 * requests that load the same version both save (`LOCKS.optimistic`).
 */
export function lockMeets(read: LockRead, need: LockNeed): boolean | "unread" {
  if (read.kind === "none") return false;
  if (read.kind === "unread") return "unread";
  const fact = LOCKS[read.mode];
  return fact === undefined ? "unread" : fact[need];
}

/** Whether an object literal has the key `name`, written as `name: value` or `name`. */
export function hasKey(object: ts.ObjectLiteralExpression, name: string): boolean {
  return object.properties.some(
    (property) =>
      (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) &&
      (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
      property.name.text === name,
  );
}

/** The `lock` in the options of `findOne`. */
export function lockOfOptions(ctx: FileContext, options: ts.Expression | undefined): LockRead {
  if (options === undefined) return { kind: "none" };
  const object = objectLiteralOf(ctx.types, options);
  if (object === undefined) return { kind: "unread" };
  const lock = propertyOf(object, "lock");
  if (lock === undefined) {
    return object.properties.every((p) => ts.isPropertyAssignment(p))
      ? { kind: "none" }
      : { kind: "unread" };
  }
  const value = objectLiteralOf(ctx.types, lock.initializer);
  if (value === undefined) return { kind: "unread" };
  const mode = propertyOf(value, "mode");
  const text = mode === undefined ? undefined : literalText(unwrapped(mode.initializer));
  return text === undefined ? { kind: "unread" } : { kind: "mode", mode: text };
}

/** The lock a query builder chain that ends in `getOne()` sets with `setLock`. */
export function lockOfBuilder(ctx: FileContext, call: ts.CallExpression): LockRead {
  let node: ts.Expression = call;
  while (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const found = typeormCall(ctx, node);
    if (found?.method === "setLock") {
      const [first] = node.arguments;
      const mode = first === undefined ? undefined : literalText(unwrapped(first));
      return mode === undefined ? { kind: "unread" } : { kind: "mode", mode };
    }
    node = unwrapped(node.expression.expression);
  }
  return { kind: "none" };
}

/** Why a lock is not read, after "the `lock` of `x(…)` ": not a literal, or a mode not in the table. */
export function lockUnreadWhy(read: LockRead): string {
  return read.kind === "mode"
    ? `has the mode \`${read.mode}\`, which TypeORM does not declare`
    : "is not an object literal";
}

/** The fix for a lock that is not read: a mode TypeORM declares, or the lock written as a literal. */
export function lockUnreadHint(read: LockRead, literal: string): string {
  return read.kind === "mode"
    ? 'use a lock mode TypeORM declares: `lock: { mode: "pessimistic_write" }` in a transaction'
    : literal;
}
