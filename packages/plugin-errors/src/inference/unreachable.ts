import ts from "@stateward/core/typescript";
import type { Literal, TypeQueries } from "@stateward/core";
import { stripParentheses } from "../syntax.js";

/*
 * A `throw` that cannot run because the value it is about has no case left: the `default` of a
 * `switch` whose cases cover every value of its type, a `throw` after an `if` chain that returns
 * for every value, or a `throw` that names a value TypeScript has narrowed to `never`. Code
 * written to fail loudly if the type ever grows (`default: throw new Error("unknown kind")`) is not
 * an error a caller can get while the types hold.
 */

function keyOf(literal: Literal): string {
  return `${typeof literal.value}:${String(literal.value)}`;
}

/** The values of `node`'s type, or undefined when they are not a finite set of literals. */
function valuesOf(types: TypeQueries, node: ts.Node): Set<string> | undefined {
  const literals = types.literalsOf(node);
  return literals === "not-finite" ? undefined : new Set(literals.map(keyOf));
}

/** Whether every value of `all` is in `covered`. */
function covers(covered: ReadonlySet<string>, all: ReadonlySet<string>): boolean {
  return [...all].every((value) => covered.has(value));
}

/** The `default` clause the statement sits in directly (in its statements, or a block of them). */
function defaultClauseOf(node: ts.Node): ts.DefaultClause | undefined {
  let at = node.parent;
  while (ts.isBlock(at)) at = at.parent;
  return ts.isDefaultClause(at) ? at : undefined;
}

/** A `default` that no value of the switched expression reaches: the cases cover its type. */
function unreachableDefault(types: TypeQueries, clause: ts.DefaultClause): boolean {
  const clauses = clause.parent.clauses;
  const index = clauses.indexOf(clause);
  // A case with no statements just before it falls through into the default.
  const before = index > 0 ? clauses[index - 1] : undefined;
  if (before?.statements.length === 0) return false;
  const all = valuesOf(types, clause.parent.parent.expression);
  if (all === undefined) return false;
  if (all.size === 0) return false;
  const covered = new Set<string>();
  for (const one of clauses) {
    if (!ts.isCaseClause(one)) continue;
    const values = valuesOf(types, one.expression);
    if (values?.size !== 1) return false;
    for (const value of values) covered.add(value);
  }
  return covers(covered, all);
}

/** `x === A`, `A === x`, or several joined by `||`: the reference's text and the tested values. */
function testedValues(
  types: TypeQueries,
  condition: ts.Expression,
): { reference: ts.Expression; text: string; values: Set<string> } | undefined {
  const node = stripParentheses(condition);
  if (!ts.isBinaryExpression(node)) return undefined;
  if (node.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
    const left = testedValues(types, node.left);
    const right = testedValues(types, node.right);
    if (left === undefined || left.text !== right?.text) return undefined;
    return { ...left, values: new Set([...left.values, ...right.values]) };
  }
  if (
    node.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
    node.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsToken
  ) {
    return undefined;
  }
  for (const [reference, literal] of [
    [node.left, node.right],
    [node.right, node.left],
  ] as const) {
    if (!ts.isIdentifier(reference) && !ts.isPropertyAccessExpression(reference)) continue;
    const values = valuesOf(types, literal);
    if (values?.size !== 1) continue;
    return { reference, text: reference.getText(), values };
  }
  return undefined;
}

function alwaysExits(node: ts.Statement): boolean {
  if (ts.isBlock(node)) {
    const last = node.statements.at(-1);
    return last !== undefined && alwaysExits(last);
  }
  return ts.isReturnStatement(node) || ts.isThrowStatement(node);
}

/**
 * A `throw` after `if` statements of its block that test one value against literals and exit,
 * covering every value of its type: `if (k === "a") return 1; if (k === "b") return 2; throw …`.
 */
function afterCoveringChain(types: TypeQueries, node: ts.ThrowStatement): boolean {
  const block = node.parent;
  if (!ts.isBlock(block) && !ts.isSourceFile(block)) return false;
  const index = block.statements.indexOf(node);
  let first: ts.Expression | undefined;
  let text: string | undefined;
  const covered = new Set<string>();
  for (let at = index - 1; at >= 0; at -= 1) {
    const statement = block.statements[at];
    if (statement === undefined || !ts.isIfStatement(statement)) break;
    let chain: ts.IfStatement | undefined = statement;
    const ifs: ts.IfStatement[] = [];
    // `if … else if …` with every branch exiting, and no final `else`.
    while (chain !== undefined) {
      ifs.push(chain);
      const next: ts.Statement | undefined = chain.elseStatement;
      chain = next !== undefined && ts.isIfStatement(next) ? next : undefined;
      if (next !== undefined && !ts.isIfStatement(next)) return false;
    }
    for (const one of ifs) {
      if (!alwaysExits(one.thenStatement)) return false;
      const tested = testedValues(types, one.expression);
      if (tested === undefined) return false;
      if (text !== undefined && tested.text !== text) return false;
      text = tested.text;
      first = tested.reference;
      for (const value of tested.values) covered.add(value);
    }
  }
  if (first === undefined) return false;
  const all = valuesOf(types, first);
  return all !== undefined && all.size > 0 && covers(covered, all);
}

/** A reference in the thrown expression whose type TypeScript has narrowed to `never`. */
function namesNever(types: TypeQueries, node: ts.ThrowStatement): boolean {
  let found = false;
  const visit = (inner: ts.Node): void => {
    if (found || ts.isFunctionLike(inner)) return;
    if (
      (ts.isIdentifier(inner) && !ts.isPropertyAccessExpression(inner.parent)) ||
      ts.isPropertyAccessExpression(inner)
    ) {
      if (types.typeTextOf(inner) === "never") {
        found = true;
        return;
      }
    }
    ts.forEachChild(inner, visit);
  };
  visit(node.expression);
  return found;
}

/** Whether a `throw` cannot run while the types hold (see above). */
export function cannotRun(types: TypeQueries, node: ts.ThrowStatement): boolean {
  const clause = defaultClauseOf(node);
  if (clause !== undefined && unreachableDefault(types, clause)) return true;
  return afterCoveringChain(types, node) || namesNever(types, node);
}
