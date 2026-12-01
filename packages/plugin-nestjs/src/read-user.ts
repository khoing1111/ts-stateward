// Reads what the `current-user-type` and `guard-sets-user` guarantees prove (model.ts): each
// Passport strategy with the type its `validate()` returns, a guard's `handleRequest`, each
// handler parameter a current-user decorator gives, `PassportModule.register({ property })`, and
// whether a guard marked as authenticating returns `true` only after setting `request.user`.
import ts from "@stateward/core/typescript";
import type { TypeQueries, Unread } from "@stateward/core";
import {
  calleeName,
  classChainOf,
  declaredAs,
  decoratorCall,
  isFrom,
  literalText,
  locationOf,
  oneLine,
  originOf,
  unwrapped,
} from "./nest.js";
import {
  PASSPORT_DEFAULT_NAMES,
  PASSPORT_DEFAULT_NAMES_STATED,
  REQUEST_USER_STATED,
  REQUEST,
  statedFor,
} from "./facts.js";
import type {
  GuardProof,
  PassportProperty,
  StrategyModel,
  UserParam,
  UserType,
  UserTypeMember,
} from "./model.js";

const PASSPORT_STRATEGY: ReadonlySet<string> = new Set(["PassportStrategy"]);
const CREATE_PARAM_DECORATOR: ReadonlySet<string> = new Set(["createParamDecorator"]);
const PASSPORT_MODULE: ReadonlySet<string> = new Set(["PassportModule"]);
const AUTH_GUARD: ReadonlySet<string> = new Set(["AuthGuard"]);
const GET_REQUEST: ReadonlySet<string> = new Set([REQUEST.getRequest.name]);
const CAN_ACTIVATE: ReadonlySet<string> = new Set(["canActivate"]);
const REFLECTOR_READS: ReadonlySet<string> = new Set([
  "get",
  "getAllAndOverride",
  "getAllAndMerge",
]);

/** Values Passport reads as "no user": authentication fails, the route answers 401. */
const NO_USER: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.NullKeyword,
  ts.SyntaxKind.UndefinedKeyword,
  ts.SyntaxKind.FalseKeyword,
  ts.SyntaxKind.VoidKeyword,
]);

function isNoUser(node: ts.TypeNode): boolean {
  if (NO_USER.has(node.kind)) return true;
  return ts.isLiteralTypeNode(node) && NO_USER.has(node.literal.kind);
}

/** `Promise<T>` → `T`; any other type as written. */
function awaitedNode(types: TypeQueries, node: ts.TypeNode): ts.TypeNode {
  let at = node;
  while (ts.isParenthesizedTypeNode(at)) at = at.type;
  // The platform's promise type (`Promise<T>`, `PromiseLike<T>`), not a project type of that name.
  if (
    ts.isTypeReferenceNode(at) &&
    at.typeArguments?.length === 1 &&
    at.typeArguments[0] !== undefined &&
    types.isPlatformName(at.typeName) &&
    types.isPromiseLike(at)
  ) {
    return awaitedNode(types, at.typeArguments[0]);
  }
  return at;
}

/** The members of a union type node, each without parentheses; the node itself otherwise. */
function membersOf(node: ts.TypeNode): ts.TypeNode[] {
  let at = node;
  while (ts.isParenthesizedTypeNode(at)) at = at.type;
  return ts.isUnionTypeNode(at) ? at.types.flatMap(membersOf) : [at];
}

/** Where the type a type reference names is declared: two `User` types of two files differ. */
function typeIdOf(types: TypeQueries, node: ts.TypeNode): string | null {
  if (!ts.isTypeReferenceNode(node)) return null;
  const symbol = types.symbolAt(node.typeName);
  const declaration = symbol === undefined ? undefined : types.declarationOf(symbol);
  return declaration === undefined
    ? null
    : `${declaration.file}#${String(declaration.node.getStart())}`;
}

function memberOf(types: TypeQueries, node: ts.TypeNode): UserTypeMember {
  const text = oneLine(node);
  return {
    text,
    id: typeIdOf(types, node),
    any: types.isOpenType(node),
    builtin: types.builtinTypeOf(node, "as-is") ?? null,
    properties:
      types
        .propertyTypesOf(node)
        ?.map(({ name, text, optional, open }) => ({ name, text, optional, open })) ?? null,
  };
}

/** A return type written as the method's own type parameter: its default (`<TUser = Reader>`). */
function defaulted(fn: ts.MethodDeclaration, node: ts.TypeNode): ts.TypeNode {
  if (!ts.isTypeReferenceNode(node) || node.typeArguments !== undefined) return node;
  const parameter = fn.typeParameters?.find((one) => one.name.text === oneLine(node.typeName));
  return parameter?.default ?? node;
}

/**
 * The type a function gives as the user, from its declared return type: `Promise<T>` is
 * awaited, and the values Passport reads as "no user" (`false`, `null`, `undefined`) are left
 * out. `label` names the function in a message: `JwtStrategy.validate()`.
 */
export function userTypeOf(
  types: TypeQueries,
  fn: ts.MethodDeclaration,
  label: string,
  passport: boolean,
): UserType {
  if (fn.type === undefined) {
    return {
      kind: "unread",
      reason: `\`${label}\` has no declared return type`,
      hint: `declare what \`${label.replace(/\(\)$/, "")}\` returns, for example \`(…): Promise<User>\``,
      location: locationOf(fn.name),
    };
  }
  // Each member is awaited: `Promise<User> | User` gives `User`.
  const nodes = membersOf(defaulted(fn, fn.type))
    .flatMap((one) => membersOf(awaitedNode(types, one)))
    .filter((one) => !passport || !isNoUser(one));
  const members = nodes.map((one) => memberOf(types, one));
  if (members.some((one) => one.any)) {
    return {
      kind: "unread",
      reason: `\`${label}\` returns \`${oneLine(fn.type)}\``,
      hint: `declare what \`${label.replace(/\(\)$/, "")}\` returns as the user's type`,
      location: locationOf(fn.type),
    };
  }
  return {
    kind: "typed",
    text: [...new Set(nodes.map((one) => oneLine(one)))].join(" | "),
    members,
    location: locationOf(fn.type),
  };
}

function methodNamed(node: ts.ClassDeclaration, name: string): ts.MethodDeclaration | undefined {
  return node.members.find(
    (member): member is ts.MethodDeclaration =>
      ts.isMethodDeclaration(member) && member.name.getText() === name && member.body !== undefined,
  );
}

/** The name a strategy package's `Strategy` registers under, as the docs state it; null when not known. */
function defaultNameOf(pkg: string, file: string): string | null {
  const name = Object.hasOwn(PASSPORT_DEFAULT_NAMES, pkg) ? PASSPORT_DEFAULT_NAMES[pkg] : undefined;
  if (name === undefined) return null;
  return statedFor(PASSPORT_DEFAULT_NAMES_STATED, file).kind === "known" ? name : null;
}

/** `class JwtStrategy extends PassportStrategy(Strategy, "jwt")`, read; undefined for any other class. */
export function strategyOf(
  types: TypeQueries,
  node: ts.ClassDeclaration,
): StrategyModel | undefined {
  if (node.name === undefined) return undefined;
  const written = node.heritageClauses?.find(
    (clause) => clause.token === ts.SyntaxKind.ExtendsKeyword,
  )?.types[0]?.expression;
  const base = written === undefined ? undefined : unwrapped(written);
  if (
    base === undefined ||
    !ts.isCallExpression(base) ||
    isFrom(types, calleeName(base.expression), "@nestjs/passport", PASSPORT_STRATEGY) === undefined
  ) {
    return undefined;
  }
  const [strategy, named] = base.arguments;
  const origin =
    strategy === undefined ? undefined : originOf(types, calleeName(unwrapped(strategy)));
  const name =
    named !== undefined
      ? (literalText(named) ?? null)
      : origin?.kind === "package"
        ? defaultNameOf(origin.package, node.getSourceFile().fileName)
        : null;
  const label = `${node.name.text}.validate()`;
  const validate = methodNamed(node, "validate");
  const assigned = statedFor(REQUEST_USER_STATED, node.getSourceFile().fileName);
  return {
    name: node.name.text,
    location: locationOf(validate?.name ?? node.name),
    strategy: name,
    user:
      assigned.kind === "unread"
        ? {
            kind: "unread",
            reason: assigned.reason,
            hint: assigned.hint ?? "check by hand what the guard sets as the user",
            location: locationOf(node.name),
          }
        : validate === undefined
          ? {
              kind: "unread",
              reason: `\`${node.name.text}\` has no \`validate()\``,
              hint: "add `validate()` with a declared return type",
              location: locationOf(node.name),
            }
          : userTypeOf(types, validate, label, true),
  };
}

/** `handleRequest` of a guard class or its project base classes: what it returns replaces the user. */
export function handleRequestOf(types: TypeQueries, node: ts.ClassDeclaration): UserType | null {
  const chain = classChainOf(types, node);
  if (chain.kind === "unread") {
    return {
      kind: "unread",
      reason: `whether a base class of \`${node.name?.text ?? "the guard"}\` writes \`handleRequest\`: ${chain.reason}`,
      hint: chain.hint ?? "write `handleRequest` nearer to the guard",
      location: chain.location ?? locationOf(node.name ?? node),
    };
  }
  for (const at of chain.value.classes) {
    const own = methodNamed(at, "handleRequest");
    if (own !== undefined) {
      return userTypeOf(types, own, `${at.name?.text ?? "the guard"}.handleRequest()`, false);
    }
  }
  return null;
}

/** The returned expressions of a function: an arrow's body, or each `return` not in a nested function. */
export function returnsOf(
  fn: ts.ArrowFunction | ts.FunctionExpression | ts.MethodDeclaration | ts.FunctionDeclaration,
): ts.Expression[] {
  const body = fn.body;
  if (body === undefined) return [];
  if (!ts.isBlock(body)) return [body];
  const found: ts.Expression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isReturnStatement(node) && node.expression !== undefined) found.push(node.expression);
    if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit);
  };
  ts.forEachChild(body, visit);
  return found;
}

/** `x as T`, `x!`, `(x)`, `await x`: the expression inside. */
function bare(node: ts.Expression): ts.Expression {
  let at = unwrapped(node);
  while (ts.isNonNullExpression(at) || ts.isAwaitExpression(at)) at = unwrapped(at.expression);
  return at;
}

/** `….getRequest()` of `@nestjs/common`'s arguments host, resolved by declaration. */
export function isGetRequest(types: TypeQueries, node: ts.Expression): boolean {
  const at = bare(node);
  return (
    ts.isCallExpression(at) &&
    ts.isPropertyAccessExpression(at.expression) &&
    isFrom(types, at.expression.name, REQUEST.getRequest.package, GET_REQUEST) !== undefined
  );
}

/** The request property an expression reads: `request.user`, `ctx.switchToHttp().getRequest().user`. */
function requestKeyOf(
  types: TypeQueries,
  node: ts.Expression,
  requests: ReadonlySet<string>,
  aliases: ReadonlyMap<string, string> = new Map(),
): string | undefined {
  const at = bare(node);
  if (ts.isIdentifier(at)) return aliases.get(at.text);
  const object = ts.isPropertyAccessExpression(at)
    ? at.expression
    : ts.isElementAccessExpression(at)
      ? at.expression
      : undefined;
  if (object === undefined) return undefined;
  const fromRequest =
    isGetRequest(types, object) ||
    (ts.isIdentifier(bare(object)) && requests.has(bare(object).getText()));
  if (!fromRequest) return undefined;
  return ts.isPropertyAccessExpression(at)
    ? at.name.text
    : ts.isElementAccessExpression(at)
      ? literalText(at.argumentExpression)
      : undefined;
}

/** The variables of a body that hold the request (`const request = ctx.switchToHttp().getRequest()`). */
function requestVariables(types: TypeQueries, body: ts.Node): Set<string> {
  const names = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined &&
      isGetRequest(types, node.initializer)
    ) {
      names.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
  return names;
}

/** The variables of a body that hold a request property (`const user = request.user`), by name. */
function keyVariables(
  types: TypeQueries,
  body: ts.Node,
  requests: ReadonlySet<string>,
): Map<string, string> {
  const names = new Map<string, string>();
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined
    ) {
      const key = requestKeyOf(types, node.initializer, requests);
      if (key !== undefined) names.set(node.name.text, key);
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
  return names;
}

/**
 * What a current-user decorator's factory returns: the request property, without and with an
 * argument (`data ? user?.[data] : user` returns `request.user` when the decorator gets none),
 * or why it is not read.
 */
type DecoratorRead =
  | { kind: "key"; bare: string | undefined; withData: string | undefined }
  | { kind: "other"; reads: string }
  | undefined;

function decoratorRead(types: TypeQueries, callee: ts.Node): DecoratorRead {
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
  const factory = init.arguments[0] === undefined ? undefined : unwrapped(init.arguments[0]);
  if (factory === undefined || !(ts.isArrowFunction(factory) || ts.isFunctionExpression(factory))) {
    return undefined;
  }
  const requests = requestVariables(types, factory.body);
  const aliases = keyVariables(types, factory.body, requests);
  const dataName = factory.parameters[0]?.name;
  const data = dataName !== undefined && ts.isIdentifier(dataName) ? dataName.text : undefined;
  /** The key a returned expression gives, when the decorator gets an argument or not. */
  const keyOf = (node: ts.Expression, withData: boolean): string | undefined => {
    const at = bare(node);
    if (ts.isConditionalExpression(at) && data !== undefined) {
      const test = bare(at.condition);
      if (ts.isIdentifier(test) && test.text === data) {
        return keyOf(withData ? at.whenTrue : at.whenFalse, withData);
      }
    }
    return requestKeyOf(types, at, requests, aliases);
  };
  const same = (keys: (string | undefined)[]): string | undefined => {
    const [first] = keys;
    return first !== undefined && keys.every((key) => key === first) ? first : undefined;
  };
  const returned = returnsOf(factory);
  const bareKey = same(returned.map((one) => keyOf(one, false)));
  const withData =
    data !== undefined && readsName(factory.body, data)
      ? same(returned.map((one) => keyOf(one, true)))
      : bareKey;
  if (bareKey !== undefined || withData !== undefined) {
    return { kind: "key", bare: bareKey, withData };
  }
  // A factory that reads `request.user` and returns something else: a field of it, a mapped value.
  const reads = readKeys(types, factory.body, requests);
  return reads.length > 0 ? { kind: "other", reads: reads[0] ?? "user" } : undefined;
}

function readsName(body: ts.Node, name: string): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isIdentifier(node) && node.text === name) found = true;
    else ts.forEachChild(node, visit);
  };
  visit(body);
  return found;
}

function readKeys(types: TypeQueries, body: ts.Node, requests: ReadonlySet<string>): string[] {
  const keys: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const key = requestKeyOf(types, node, requests);
      if (key !== undefined && key !== "headers" && key !== "body") keys.push(key);
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
  return keys;
}

/** The parameters of a handler that a current-user decorator gives (`@CurrentUser() user: User`). */
export function userParamsOf(types: TypeQueries, method: ts.MethodDeclaration): UserParam[] {
  const params: UserParam[] = [];
  for (const parameter of method.parameters) {
    if (!ts.isIdentifier(parameter.name)) continue;
    for (const decorator of ts.getDecorators(parameter) ?? []) {
      const call = decoratorCall(decorator);
      const read = decoratorRead(types, calleeName(call?.expression ?? decorator.expression));
      if (read === undefined) continue;
      const text = oneLine(decorator);
      const written = text.startsWith("@") ? text : `@${text}`;
      const declared = parameter.type === undefined ? "any" : oneLine(parameter.type);
      const nodes = parameter.type === undefined ? [] : membersOf(parameter.type);
      const kept = nodes.filter((one) => !isNoUser(one));
      const members = kept.map((one) => memberOf(types, one));
      const argument = (call?.arguments.length ?? 0) > 0;
      const key = read.kind === "key" ? (argument ? read.withData : read.bare) : undefined;
      const reads = read.kind === "other" ? read.reads : (read.bare ?? read.withData ?? "user");
      const unread =
        key !== undefined
          ? null
          : argument
            ? {
                reason: `\`${written}\` passes an argument the decorator's factory reads`,
                hint: `return \`request.${reads}\` from the decorator, and read its fields in the handler`,
              }
            : {
                reason: `\`${written}\` returns a value made from \`request.${reads}\`, not \`request.${reads}\` itself`,
                hint: `return \`request.${reads}\` from the decorator, and read its fields in the handler`,
              };
      params.push({
        name: parameter.name.text,
        location: locationOf(parameter.name),
        written,
        key: key ?? reads,
        declared,
        members,
        any: parameter.type === undefined || members.some((one) => one.any),
        acceptsUndefined:
          parameter.questionToken !== undefined || types.canBeUndefined(parameter.name),
        acceptsNull: nodes.some(
          (one) => ts.isLiteralTypeNode(one) && one.literal.kind === ts.SyntaxKind.NullKeyword,
        ),
        unread,
      });
    }
  }
  return params;
}

/** `PassportModule.register({ property: "principal" })`: the request key Passport writes. */
export function passportPropertyOf(
  types: TypeQueries,
  call: ts.CallExpression,
): PassportProperty | undefined {
  if (!ts.isPropertyAccessExpression(call.expression)) return undefined;
  const method = call.expression.name.text;
  if (method !== "register" && method !== "registerAsync") return undefined;
  if (
    isFrom(types, calleeName(call.expression.expression), "@nestjs/passport", PASSPORT_MODULE) ===
    undefined
  ) {
    return undefined;
  }
  const options = call.arguments[0] === undefined ? undefined : unwrapped(call.arguments[0]);
  if (
    method === "registerAsync" ||
    options === undefined ||
    !ts.isObjectLiteralExpression(options)
  ) {
    return {
      location: locationOf(call),
      reason: "the options of `PassportModule.register` are not an object literal",
      hint: "pass `PassportModule.register` an object literal",
    };
  }
  const property = options.properties.find(
    (one): one is ts.PropertyAssignment =>
      ts.isPropertyAssignment(one) && one.name.getText() === "property",
  );
  // The docs name the `property` option but do not say what it does: where the guard then puts
  // the user is not known.
  return property === undefined
    ? undefined
    : {
        location: locationOf(property),
        reason: "the NestJS docs do not describe the `property` of `PassportModule.register`",
        hint: "check by hand which request property holds the user",
      };
}

// ---------------------------------------------------------------------------------------------
// `guard-sets-user`: `canActivate` returns `true` only after setting `request.user`.

/**
 * The properties a class (a guard, an interceptor, a middleware) assigns on objects other than
 * itself in any of its methods (`request.user = …`, `req["account"] = …`), sorted: whether it sets
 * the request user is decided against Passport's property for the project.
 */
export function assignedKeys(node: ts.ClassDeclaration): string[] {
  const keys = new Set<string>();
  const visit = (child: ts.Node): void => {
    if (ts.isBinaryExpression(child) && child.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const key = assignedKey(child.left);
      if (key !== undefined) keys.add(key);
    }
    ts.forEachChild(child, visit);
  };
  for (const member of node.members) visit(member);
  return [...keys].sort();
}

/** `x.user` or `x["user"]`, for any `x` but `this`: the property's name. */
function assignedKey(node: ts.Expression): string | undefined {
  const at = bare(node);
  if (!ts.isPropertyAccessExpression(at) && !ts.isElementAccessExpression(at)) return undefined;
  if (bare(at.expression).kind === ts.SyntaxKind.ThisKeyword) return undefined;
  return ts.isPropertyAccessExpression(at) ? at.name.text : literalText(at.argumentExpression);
}

/** A middleware class of the project (a `use` method) and the request properties it assigns. */
export function userMiddlewareOf(
  node: ts.ClassDeclaration,
): { name: string; location: ReturnType<typeof locationOf>; assigns: string[] } | undefined {
  if (node.name === undefined || methodNamed(node, "use") === undefined) return undefined;
  const assigns = assignedKeys(node);
  return assigns.length > 0
    ? { name: node.name.text, location: locationOf(node.name), assigns }
    : undefined;
}

/** Whether a class extends Passport's `AuthGuard(…)` through project classes; unread past the limit. */
function extendsAuthGuard(types: TypeQueries, node: ts.ClassDeclaration): boolean | Unread {
  const chain = classChainOf(types, node);
  if (chain.kind === "unread") return chain;
  const { base } = chain.value;
  return (
    base !== undefined &&
    ts.isCallExpression(base) &&
    isFrom(types, calleeName(base.expression), "@nestjs/passport", AUTH_GUARD) !== undefined
  );
}

/** A `handleRequest` of the class or its project base classes, below Passport's `AuthGuard`. */
function ownHandleRequest(
  types: TypeQueries,
  node: ts.ClassDeclaration,
): ts.MethodDeclaration | undefined {
  const chain = classChainOf(types, node);
  if (chain.kind === "unread") return methodNamed(node, "handleRequest");
  for (const at of chain.value.classes) {
    const own = methodNamed(at, "handleRequest");
    if (own !== undefined) return own;
  }
  return undefined;
}

/** Whether a value can be `undefined`, `null` or `false`: Passport and Nest read it as no user. */
function canBeFalsy(types: TypeQueries, node: ts.Expression): boolean {
  return types.canBeUndefined(node) || types.canBeNull(node) || types.canBeFalse(node);
}

/**
 * Whether a statement sets the user: it is `request.user = value` itself (not an assignment
 * inside a condition), on the request of `canActivate`, with a value that is never `undefined`,
 * `null` or `false`.
 */
function setsUser(
  types: TypeQueries,
  statement: ts.Statement,
  requests: ReadonlySet<string>,
  key: string,
): boolean {
  if (!ts.isExpressionStatement(statement)) return false;
  const expression = bare(statement.expression);
  return (
    ts.isBinaryExpression(expression) &&
    expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    requestKeyOf(types, expression.left, requests) === key &&
    !canBeFalsy(types, expression.right)
  );
}

/**
 * `super.canActivate(…)`, resolved to `CanActivate` of `@nestjs/common`, which Passport's
 * `AuthGuard` implements (`IAuthGuard = CanActivate & …`); the caller checks the class extends it.
 */
function isSuperCanActivate(types: TypeQueries, node: ts.Expression): boolean {
  const at = unwrapped(node);
  return (
    ts.isCallExpression(at) &&
    ts.isPropertyAccessExpression(at.expression) &&
    at.expression.expression.kind === ts.SyntaxKind.SuperKeyword &&
    isFrom(types, at.expression.name, "@nestjs/common", CAN_ACTIVATE) !== undefined
  );
}

/** Whether a block always ends without letting the request through: `throw`, or `return false`. */
function endsWithoutUser(statement: ts.Statement): boolean {
  if (ts.isThrowStatement(statement)) return true;
  if (
    ts.isReturnStatement(statement) &&
    statement.expression !== undefined &&
    bare(statement.expression).kind === ts.SyntaxKind.FalseKeyword
  ) {
    return true;
  }
  if (ts.isBlock(statement)) {
    const last = statement.statements[statement.statements.length - 1];
    return last !== undefined && endsWithoutUser(last);
  }
  return false;
}

/**
 * Whether `request.user` is set on every path before `at`: a statement before it, in one of the
 * blocks that hold it, sets it; or a `try` block does, and every `catch` throws or returns `false`.
 */
function setBefore(
  types: TypeQueries,
  at: ts.Node,
  body: ts.Node,
  requests: ReadonlySet<string>,
  passport: boolean,
  key: string,
): boolean {
  for (let child: ts.Node = at; child !== body; child = child.parent) {
    const parent = child.parent;
    if (!ts.isBlock(parent)) continue;
    const index = parent.statements.findIndex((one) => one === child);
    for (const statement of parent.statements.slice(0, Math.max(0, index))) {
      if (setsUser(types, statement, requests, key)) return true;
      // `await super.canActivate(context)` of Passport's `AuthGuard` sets the user or throws
      // (through `handleRequest`, read before this).
      if (passport && ts.isExpressionStatement(statement)) {
        const at = unwrapped(statement.expression);
        if (ts.isAwaitExpression(at) && isSuperCanActivate(types, at.expression)) return true;
      }
      if (
        ts.isTryStatement(statement) &&
        statement.tryBlock.statements.some((one) => setsUser(types, one, requests, key)) &&
        (statement.catchClause === undefined || endsWithoutUser(statement.catchClause.block))
      ) {
        return true;
      }
    }
  }
  return false;
}

/** A `Reflector` read (`get`, `getAllAndOverride`, `getAllAndMerge`), or a variable that holds one. */
function isReflectorRead(types: TypeQueries, node: ts.Expression, body: ts.Node): boolean {
  let at = bare(node);
  if (
    ts.isBinaryExpression(at) &&
    at.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
  ) {
    if (bare(at.right).kind !== ts.SyntaxKind.TrueKeyword) return false;
    at = bare(at.left);
  }
  if (ts.isIdentifier(at)) {
    const declared = declaredAs(types, at);
    return (
      declared.kind === "own" &&
      ts.isVariableDeclaration(declared.node) &&
      declared.node.initializer !== undefined &&
      body.pos <= declared.node.pos &&
      declared.node.end <= body.end &&
      isReflectorRead(types, declared.node.initializer, body)
    );
  }
  return (
    ts.isCallExpression(at) &&
    ts.isPropertyAccessExpression(at.expression) &&
    isFrom(types, at.expression.name, "@nestjs/core", REFLECTOR_READS) !== undefined
  );
}

/**
 * How a `return true` sits under the `if` statements around it: `public` when one of them tests a
 * mark read with `Reflector` as truthy (the route is marked public), `negated` when one tests it
 * as falsy (routes without the mark pass), `none` otherwise.
 */
function publicCheck(
  types: TypeQueries,
  node: ts.Node,
  body: ts.Node,
): { kind: "public" | "none" } | { kind: "negated"; written: string } {
  for (let child: ts.Node = node; child !== body; child = child.parent) {
    const parent = child.parent;
    if (!ts.isIfStatement(parent) || parent.thenStatement !== child) continue;
    const condition = bare(parent.expression);
    if (isReflectorRead(types, condition, body)) return { kind: "public" };
    if (
      ts.isPrefixUnaryExpression(condition) &&
      condition.operator === ts.SyntaxKind.ExclamationToken &&
      isReflectorRead(types, condition.operand, body)
    ) {
      return { kind: "negated", written: oneLine(parent.expression) };
    }
  }
  return { kind: "none" };
}

/**
 * Whether a condition holds whenever there is no user: `!user`, `user === null`, or an `||` one
 * of whose sides does (`err || !user`). An `&&` (`!user && this.strict`) holds only sometimes.
 */
function testsNoUser(node: ts.Expression, name: string): boolean {
  const at = bare(node);
  if (ts.isBinaryExpression(at)) {
    const operator = at.operatorToken.kind;
    if (operator === ts.SyntaxKind.BarBarToken) {
      return testsNoUser(at.left, name) || testsNoUser(at.right, name);
    }
    if (
      operator === ts.SyntaxKind.EqualsEqualsToken ||
      operator === ts.SyntaxKind.EqualsEqualsEqualsToken
    ) {
      const [named, other] = ts.isIdentifier(bare(at.left))
        ? [bare(at.left), bare(at.right)]
        : [bare(at.right), bare(at.left)];
      return (
        ts.isIdentifier(named) &&
        named.text === name &&
        (other.kind === ts.SyntaxKind.NullKeyword ||
          other.kind === ts.SyntaxKind.FalseKeyword ||
          (ts.isIdentifier(other) && other.text === "undefined"))
      );
    }
    return false;
  }
  return (
    ts.isPrefixUnaryExpression(at) &&
    at.operator === ts.SyntaxKind.ExclamationToken &&
    ts.isIdentifier(bare(at.operand)) &&
    bare(at.operand).getText() === name
  );
}

/**
 * Whether an overridden `handleRequest` never gives "no user": every `return` returns an object
 * literal, or an `if` that tests its user parameter and throws comes before every `return`.
 */
function handleRequestThrows(fn: ts.MethodDeclaration): boolean {
  const user = fn.parameters[1]?.name;
  if (fn.body === undefined) return false;
  const returns = returnsOf(fn);
  if (returns.every((one) => ts.isObjectLiteralExpression(bare(one)))) return true;
  if (user === undefined || !ts.isIdentifier(user)) return false;
  // A `try` with no `catch` and an empty `finally` runs its block as if it were not there.
  const statements = fn.body.statements.flatMap((statement) =>
    ts.isTryStatement(statement) &&
    statement.catchClause === undefined &&
    (statement.finallyBlock?.statements.length ?? 0) === 0
      ? [...statement.tryBlock.statements]
      : [statement],
  );
  return statements.some(
    (statement) =>
      ts.isIfStatement(statement) &&
      testsNoUser(statement.expression, user.text) &&
      endsWithoutUser(statement.thenStatement) &&
      returns.every((one) => one.pos > statement.end),
  );
}

/**
 * Whether the guard sets each request property it may set as the user before it lets a request
 * through: `user`, Passport's default, and each other property it assigns. The project's
 * `PassportModule.register({ property })` decides which one counts.
 */
export function guardProofsOf(
  types: TypeQueries,
  node: ts.ClassDeclaration,
): { key: string; proof: GuardProof }[] {
  const keys = [...new Set([REQUEST.user.default, ...assignedKeys(node)])].sort();
  return keys.map((key) => ({ key, proof: guardProofOf(types, node, key) }));
}

/** The `return` statements of `canActivate`, the guard's name, and what each returns, read. */
function guardProofOf(types: TypeQueries, node: ts.ClassDeclaration, key: string): GuardProof {
  const name = node.name?.text ?? "the guard";
  const extended = extendsAuthGuard(types, node);
  if (typeof extended === "object") {
    return {
      kind: "unread",
      reason: `whether \`${name}\` extends Passport's \`AuthGuard\`: ${extended.reason}`,
      hint: extended.hint ?? "extend `AuthGuard` nearer to the guard",
      location: extended.location ?? locationOf(node.name ?? node),
    };
  }
  const passport = extended;
  if (passport) {
    // Passport's `handleRequest` throws when there is no user; an override may not.
    const handleRequest = ownHandleRequest(types, node);
    if (handleRequest !== undefined && !handleRequestThrows(handleRequest)) {
      return {
        kind: "unread",
        reason: `\`${name}.handleRequest\` may return no user without throwing`,
        hint: "throw in `handleRequest` when `user` is missing: `if (error || !user) throw error ?? new UnauthorizedException()`",
        location: locationOf(handleRequest.name),
      };
    }
  }
  const canActivate = methodNamed(node, "canActivate");
  if (canActivate?.body === undefined) {
    return passport
      ? { kind: "proven" }
      : {
          kind: "unread",
          reason: `\`${name}\` declares no \`canActivate\` with a body`,
          hint: "write `canActivate` in the guard class itself",
          location: locationOf(node.name ?? node),
        };
  }
  const body = canActivate.body;
  const requests = requestVariables(types, body);
  for (const returned of returnsOf(canActivate)) {
    const value = bare(returned);
    if (value.kind === ts.SyntaxKind.FalseKeyword) continue;
    if (passport && isSuperCanActivate(types, value)) continue;
    // Whatever it returns, the user is set by then.
    if (setBefore(types, returned, body, requests, passport, key)) continue;
    const check = publicCheck(types, returned, body);
    if (value.kind === ts.SyntaxKind.TrueKeyword && check.kind === "public") continue;
    if (check.kind === "negated") {
      return {
        kind: "unread",
        reason: `it returns \`true\` under \`if (${check.written})\`, so routes without the mark pass with no user`,
        hint: "test the public mark as true: `if (this.reflector.getAllAndOverride(IS_PUBLIC, targets)) return true`",
        location: locationOf(returned),
      };
    }
    if (assignedKeys(node).includes(key) && requests.size === 0) {
      // The request comes from a helper or another context (GraphQL): not followed.
      return {
        kind: "unread",
        reason: `\`${name}.canActivate\` gets the request other than from \`switchToHttp().getRequest()\``,
        hint: "get the request with `context.switchToHttp().getRequest()` in `canActivate`",
        location: locationOf(returned),
      };
    }
    if (value.kind === ts.SyntaxKind.TrueKeyword) {
      return {
        kind: "broken",
        written: oneLine(returned.parent),
        location: locationOf(returned.parent),
      };
    }
    return {
      kind: "unread",
      reason: `\`${name}.canActivate\` returns \`${oneLine(returned)}\``,
      hint: `return \`true\` or \`false\` in \`canActivate\`, after setting \`request.${key}\``,
      location: locationOf(returned),
    };
  }
  return { kind: "proven" };
}
