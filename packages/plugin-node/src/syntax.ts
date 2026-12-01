import ts from "@stateward/core/typescript";
import { codeOnOneLine, type TypeQueries } from "@stateward/core";

/** The expression inside parentheses. */
export function withoutParentheses(node: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(node) ? withoutParentheses(node.expression) : node;
}

/** The node's code on one line (`codeOnOneLine`): a chain broken before its dots reads `a.b().c()`. */
export function oneLine(node: ts.Node): string {
  return codeOnOneLine(node.getText());
}

/** A function, method or arrow: what can hold its own signal. */
export type FunctionLike =
  ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration;

export function isFunctionLike(node: ts.Node): node is FunctionLike {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node)
  );
}

/** The name a function is known by: its own, or the variable or property that holds it. */
export function functionName(fn: FunctionLike): string | undefined {
  if ((ts.isFunctionDeclaration(fn) || ts.isFunctionExpression(fn)) && fn.name !== undefined) {
    return fn.name.text;
  }
  if (ts.isMethodDeclaration(fn)) {
    return ts.isIdentifier(fn.name) || ts.isPrivateIdentifier(fn.name) ? fn.name.text : undefined;
  }
  const parent = fn.parent;
  if (
    (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent)) &&
    ts.isIdentifier(parent.name)
  ) {
    return parent.name.text;
  }
  return undefined;
}

/** The declaration of the name an identifier reads, in any file. */
export function declarationOf(types: TypeQueries, name: ts.Identifier): ts.Node | undefined {
  const symbol = types.symbolAt(name);
  return symbol === undefined ? undefined : types.declarationOf(symbol)?.node;
}

/** Whether a variable declaration is a `const`. */
export function isConst(node: ts.VariableDeclaration): boolean {
  const list = node.parent;
  return ts.isVariableDeclarationList(list) && (list.flags & ts.NodeFlags.Const) !== 0;
}
