// Reads a parameter decorator the project makes with `createParamDecorator`: whether the value its
// factory returns is request input, which `ValidationPipe` validates only with
// `validateCustomDecorators`, or a value a guard or a middleware put on the request.
import ts from "@stateward/core/typescript";
import type { TypeQueries } from "@stateward/core";
import { calleeName, declaredAs, isFrom, unwrapped } from "./nest.js";
import type { CustomReads } from "./model.js";

const CREATE_PARAM_DECORATOR: ReadonlySet<string> = new Set(["createParamDecorator"]);

/** The request's properties that hold what the client sent. */
const INPUT: ReadonlySet<string> = new Set([
  "body",
  "query",
  "params",
  "headers",
  "cookies",
  "signedCookies",
]);

/** The factory a `createParamDecorator` call is given: written in the call, or a function of the project. */
function factoryOf(
  types: TypeQueries,
  argument: ts.Expression | undefined,
): ts.FunctionLikeDeclaration | undefined {
  if (argument === undefined) return undefined;
  const bare = unwrapped(argument);
  if (ts.isArrowFunction(bare) || ts.isFunctionExpression(bare)) return bare;
  if (!ts.isIdentifier(bare)) return undefined;
  const declared = declaredAs(types, bare);
  if (declared.kind !== "own") return undefined;
  if (ts.isFunctionDeclaration(declared.node)) return declared.node;
  if (ts.isVariableDeclaration(declared.node) && declared.node.initializer !== undefined) {
    const held = unwrapped(declared.node.initializer);
    if (ts.isArrowFunction(held) || ts.isFunctionExpression(held)) return held;
  }
  return undefined;
}

/** The name an access reads: `user` in `request.user` and `request["user"]`; undefined otherwise. */
function accessedName(node: ts.Node): string | undefined {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
    return node.argumentExpression.text;
  }
  return undefined;
}

/** Whether the factory reads one of the request's input properties anywhere in its body. */
function readsInput(body: ts.Node): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    const name = accessedName(node);
    if (name !== undefined && INPUT.has(name)) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
  return found;
}

/** The expressions a function returns, its nested functions left out; a bare `return` gives `undefined`. */
function returnedBy(body: ts.ConciseBody): ts.Expression[] {
  if (!ts.isBlock(body)) return [body];
  const returned: ts.Expression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node) && node.expression !== undefined) returned.push(node.expression);
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(body, visit);
  return returned;
}

/**
 * Whether a returned value is a property the request carries: an access chain whose first step is
 * a named property (`request.user`, `getRequest(ctx).workspace?.id`, `request.user[key]`), a
 * literal, or a choice between such values. A local `const` is read as its initializer.
 */
/** Whether a value is request state: yes, no, or followed past the limit. */
type Verdict = "yes" | "no" | "deep";

/** How many `const`s and choices a returned value is followed through. */
const VALUE_LIMIT = 4;

function both(a: Verdict, b: Verdict): Verdict {
  if (a === "no" || b === "no") return "no";
  return a === "deep" || b === "deep" ? "deep" : "yes";
}

function isRequestState(types: TypeQueries, node: ts.Expression, depth = 0): Verdict {
  if (depth > VALUE_LIMIT) return "deep";
  const bare = unwrapped(node);
  if (
    ts.isStringLiteralLike(bare) ||
    ts.isNumericLiteral(bare) ||
    bare.kind === ts.SyntaxKind.NullKeyword ||
    bare.kind === ts.SyntaxKind.TrueKeyword ||
    bare.kind === ts.SyntaxKind.FalseKeyword ||
    (ts.isIdentifier(bare) && bare.text === "undefined")
  ) {
    return "yes";
  }
  if (ts.isConditionalExpression(bare)) {
    return both(
      isRequestState(types, bare.whenTrue, depth + 1),
      isRequestState(types, bare.whenFalse, depth + 1),
    );
  }
  if (
    ts.isBinaryExpression(bare) &&
    (bare.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
      bare.operatorToken.kind === ts.SyntaxKind.BarBarToken)
  ) {
    return both(
      isRequestState(types, bare.left, depth + 1),
      isRequestState(types, bare.right, depth + 1),
    );
  }
  if (ts.isIdentifier(bare)) {
    const declared = declaredAs(types, bare);
    return declared.kind === "own" &&
      ts.isVariableDeclaration(declared.node) &&
      declared.node.initializer !== undefined &&
      (ts.getCombinedNodeFlags(declared.node) & ts.NodeFlags.Const) !== 0
      ? isRequestState(types, declared.node.initializer, depth + 1)
      : "no";
  }
  // Walk down the chain to its first step: the access right on the base.
  let first: ts.Expression | undefined;
  let current: ts.Expression = bare;
  while (ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current)) {
    first = current;
    current = unwrapped(current.expression);
  }
  return first !== undefined && ts.isPropertyAccessExpression(first) ? "yes" : "no";
}

/**
 * What a parameter decorator of the project returns, when `createParamDecorator` makes it;
 * undefined for any other decorator.
 */
export function customDecoratorReads(types: TypeQueries, callee: ts.Node): CustomReads | undefined {
  const found = declaredAs(types, callee);
  if (found.kind !== "own" || !ts.isVariableDeclaration(found.node)) return undefined;
  const init = found.node.initializer === undefined ? undefined : unwrapped(found.node.initializer);
  if (
    init === undefined ||
    !ts.isCallExpression(init) ||
    isFrom(types, calleeName(init.expression), "@nestjs/common", CREATE_PARAM_DECORATOR) ===
      undefined
  ) {
    return undefined;
  }
  const factory = factoryOf(types, init.arguments[0]);
  const body = factory?.body;
  if (factory === undefined || body === undefined) {
    return { kind: "unread", reason: "its factory is not a function of the project" };
  }
  if (readsInput(body)) return { kind: "input" };
  const verdict = returnedBy(body)
    .map((one) => isRequestState(types, one))
    .reduce<Verdict>(both, "yes");
  if (verdict === "deep") {
    return {
      kind: "unread",
      reason: `stateward follows what its factory returns up to ${String(VALUE_LIMIT)} levels`,
    };
  }
  if (verdict === "no") {
    return { kind: "unread", reason: "its factory returns more than a property of the request" };
  }
  return { kind: "request-state" };
}
