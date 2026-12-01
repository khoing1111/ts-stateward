import ts from "@stateward/core/typescript";
import type { TypeQueries } from "@stateward/core";
import { declaredAs, isConst, unwrapped } from "./typeorm.js";

/** How many `const` names and `map` calls a value is followed through. */
const FOLLOW_LIMIT = 4;

/**
 * Whether an array that its type allows to be empty is known to have an element where `use`
 * reads it. One fact is tracked: an earlier `if (items.length === 0)` (or `!items.length`,
 * `items.length < 1`) in the same function that ends in `return` or `throw`, with `items` not
 * assigned in between, or the same test as the condition of `cond ? … : use`. The fact carries through the platform array's `map` and through a `const`
 * holding the value; nothing else carries it (`filter` and `flatMap` can empty an array).
 */
export function knownNonEmpty(types: TypeQueries, value: ts.Expression, use: ts.Node): boolean {
  return nonEmpty(types, value, use, 0);
}

function nonEmpty(types: TypeQueries, start: ts.Expression, use: ts.Node, depth: number): boolean {
  if (depth > FOLLOW_LIMIT) return false;
  const value = unwrapped(start);
  if (ts.isCallExpression(value)) {
    const callee = value.expression;
    // The platform's `map` gives one element for each element it reads.
    if (
      ts.isPropertyAccessExpression(callee) &&
      callee.name.text === "map" &&
      types.platformTypeOf(callee.expression) === "Array"
    ) {
      return nonEmpty(types, callee.expression, use, depth + 1);
    }
    return false;
  }
  if (!ts.isIdentifier(value) && !ts.isPropertyAccessExpression(value)) return false;
  if (guarded(types, value, use)) return true;
  if (!ts.isIdentifier(value)) return false;
  const found = declaredAs(types, value);
  if (found.kind !== "own" || !ts.isVariableDeclaration(found.node) || !isConst(found.node)) {
    return false;
  }
  const initializer = found.node.initializer;
  return initializer !== undefined && nonEmpty(types, initializer, initializer, depth + 1);
}

/** The text a value is compared by: `ids`, `dto.ids`; the same root symbol is checked too. */
function rootOf(node: ts.Expression): ts.Identifier | undefined {
  let at = unwrapped(node);
  while (ts.isPropertyAccessExpression(at)) at = unwrapped(at.expression);
  return ts.isIdentifier(at) ? at : undefined;
}

function sameValue(types: TypeQueries, a: ts.Expression, b: ts.Expression): boolean {
  const left = unwrapped(a);
  const right = unwrapped(b);
  if (left.getText() !== right.getText()) return false;
  const rootA = rootOf(left);
  const rootB = rootOf(right);
  if (rootA === undefined || rootB === undefined) return false;
  const symbolA = types.symbolAt(rootA);
  const symbolB = types.symbolAt(rootB);
  return symbolA !== undefined && symbolA.id === symbolB?.id;
}

/** Whether `condition` is true exactly when `value` has no element: a test of its `length`. */
function testsEmpty(types: TypeQueries, condition: ts.Expression, value: ts.Expression): boolean {
  const test = unwrapped(condition);
  const isLength = (node: ts.Expression): boolean => {
    const bare = unwrapped(node);
    return (
      ts.isPropertyAccessExpression(bare) &&
      bare.name.text === "length" &&
      sameValue(types, bare.expression, value)
    );
  };
  const isNumber = (node: ts.Expression, n: number): boolean => {
    const bare = unwrapped(node);
    return ts.isNumericLiteral(bare) && Number(bare.text) === n;
  };
  if (ts.isPrefixUnaryExpression(test) && test.operator === ts.SyntaxKind.ExclamationToken) {
    return isLength(test.operand);
  }
  if (!ts.isBinaryExpression(test)) return false;
  const { left, right } = test;
  const kind = test.operatorToken.kind;
  if (kind === ts.SyntaxKind.EqualsEqualsEqualsToken || kind === ts.SyntaxKind.EqualsEqualsToken) {
    return (isLength(left) && isNumber(right, 0)) || (isNumber(left, 0) && isLength(right));
  }
  if (kind === ts.SyntaxKind.LessThanToken) return isLength(left) && isNumber(right, 1);
  if (kind === ts.SyntaxKind.GreaterThanToken) return isNumber(left, 1) && isLength(right);
  if (kind === ts.SyntaxKind.LessThanEqualsToken) return isLength(left) && isNumber(right, 0);
  return false;
}

/** Whether a statement always leaves the function or throws: `return`, `throw`, or a block ending in one. */
function leaves(statement: ts.Statement): boolean {
  if (ts.isReturnStatement(statement) || ts.isThrowStatement(statement)) return true;
  if (ts.isBlock(statement)) {
    const last = statement.statements.at(-1);
    return last !== undefined && leaves(last);
  }
  return false;
}

/** Whether `value` (or a property it is read through) is assigned anywhere in `node`. */
function assignedIn(types: TypeQueries, node: ts.Node, value: ts.Expression): boolean {
  let found = false;
  const visit = (at: ts.Node): void => {
    if (found) return;
    if (
      ts.isBinaryExpression(at) &&
      at.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      at.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    ) {
      let target = unwrapped(at.left);
      // `items.length = 0` empties it too.
      if (ts.isPropertyAccessExpression(target) && target.name.text === "length") {
        target = unwrapped(target.expression);
      }
      if (sameValue(types, target, value)) {
        found = true;
        return;
      }
    }
    ts.forEachChild(at, visit);
  };
  visit(node);
  return found;
}

/**
 * Whether an `if` before `use` in an enclosing block of the same function tests `value` for no
 * element and leaves, with `value` not assigned from there to `use`; or `use` is in the false
 * branch of a conditional expression whose condition tests `value` for no element.
 */
function guarded(types: TypeQueries, value: ts.Expression, use: ts.Node): boolean {
  let child: ts.Node = use;
  let at: ts.Node = use.parent;
  const between: ts.Node[] = [];
  for (;;) {
    // `items.length === 0 ? [] : find({ where: items })`: the query runs only when it has one.
    if (
      ts.isConditionalExpression(at) &&
      child === at.whenFalse &&
      testsEmpty(types, at.condition, value)
    ) {
      return ![at.whenFalse, ...between].some((node) => assignedIn(types, node, value));
    }
    if (ts.isBlock(at) || ts.isSourceFile(at)) {
      const index = at.statements.findIndex((statement) => statement === child);
      for (let i = index - 1; i >= 0; i--) {
        const statement = at.statements[i];
        if (statement === undefined) continue;
        if (
          ts.isIfStatement(statement) &&
          statement.elseStatement === undefined &&
          testsEmpty(types, statement.expression, value) &&
          leaves(statement.thenStatement)
        ) {
          return !between.some((node) => assignedIn(types, node, value));
        }
        between.push(statement);
      }
    }
    if (ts.isFunctionLike(at) || ts.isSourceFile(at)) return false;
    // The statement holding `use` counts as between too: `items = []; find({ where: items })`.
    if (ts.isBlock(at.parent) || ts.isSourceFile(at.parent)) between.push(at);
    child = at;
    at = at.parent;
  }
}
