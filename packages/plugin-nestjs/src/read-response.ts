// Reads what a route sends (model.ts): its interceptors, `@HttpCode`, and whether the handler
// returns a value.
import ts from "@stateward/core/typescript";
import type { BuiltinType, TypeQueries } from "@stateward/core";
import {
  calleeName,
  declaredAs,
  decoratorCall,
  isFrom,
  locationOf,
  oneLine,
  unwrapped,
} from "./nest.js";
import { assignedKeys } from "./read-user.js";
import type { InterceptorRef } from "./model.js";

const HTTP_CODE: ReadonlySet<string> = new Set(["HttpCode"]);

/** What a handler returns, awaited, when it sends no body. */
const NO_VALUE: ReadonlySet<BuiltinType | undefined> = new Set(["void", "undefined", "never"]);

/** An interceptor as written in `@UseInterceptors(…)`, `useGlobalInterceptors(…)` or `APP_INTERCEPTOR`. */
export function interceptorOf(types: TypeQueries, argument: ts.Expression): InterceptorRef {
  let bare = unwrapped(argument);
  if (ts.isNewExpression(bare)) bare = unwrapped(bare.expression);
  const found = declaredAs(types, calleeName(bare));
  if (found.kind !== "own" || !ts.isClassDeclaration(found.node)) return { kind: "other" };
  return {
    kind: "project",
    name: found.name,
    location: locationOf(found.node.name ?? found.node),
    assigns: assignedKeys(found.node),
  };
}

/** `@HttpCode(204)` or `@HttpCode(HttpStatus.NO_CONTENT)` on a method. */
export function httpCodeOf(
  types: TypeQueries,
  method: ts.MethodDeclaration,
): { status: number; written: string } | null {
  for (const decorator of ts.getDecorators(method) ?? []) {
    const call = decoratorCall(decorator);
    if (call === undefined) continue;
    if (isFrom(types, calleeName(call.expression), "@nestjs/common", HTTP_CODE) === undefined) {
      continue;
    }
    const first = call.arguments[0];
    const found = first === undefined ? "not-finite" : types.literalsOf(first);
    const [only] = found === "not-finite" ? [] : found;
    if (only === undefined || found.length !== 1 || typeof only.value !== "number") return null;
    const text = oneLine(decorator);
    return { status: only.value, written: text.startsWith("@") ? text : `@${text}` };
  }
  return null;
}

/** The return statements of a function body, not of the functions inside it. */
function returnsOf(body: ts.Node): ts.Expression[] {
  const found: ts.Expression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isReturnStatement(node) && node.expression !== undefined) found.push(node.expression);
    if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit);
  };
  ts.forEachChild(body, visit);
  return found;
}

/** Whether a handler returns a value: a declared type other than `void`, or a returned value. */
export function returnsValue(types: TypeQueries, method: ts.MethodDeclaration): boolean {
  if (method.type !== undefined) return !NO_VALUE.has(types.builtinTypeOf(method.type, "awaited"));
  if (method.body === undefined) return false;
  return returnsOf(method.body).some((expression) => {
    return (
      !NO_VALUE.has(types.builtinTypeOf(expression, "awaited")) && !types.isOpenType(expression)
    );
  });
}

/** `@Res({ passthrough: true })`. */
export function passesThrough(call: ts.CallExpression | undefined): boolean {
  const first = call?.arguments[0] === undefined ? undefined : unwrapped(call.arguments[0]);
  return (
    first !== undefined &&
    ts.isObjectLiteralExpression(first) &&
    first.properties.some(
      (property) =>
        ts.isPropertyAssignment(property) &&
        property.name.getText() === "passthrough" &&
        property.initializer.kind === ts.SyntaxKind.TrueKeyword,
    )
  );
}
