// Reads the guards of the request lifecycle (model.ts `GuardRef`): `@UseGuards`, through
// `applyDecorators` and project decorators, the metadata marks a route or controller carries
// (`@Public()`), which guards authenticate, the keys each guard reads with `Reflector`, and the
// places a handler reads `request.user`.
import ts from "@stateward/core/typescript";
import { declarationFactOf, factKeyOf } from "@stateward/core";
import type { FileContext, TypeQueries, Unread } from "@stateward/core";

/** The facts lines a file's guards are read with, and those left out for its project's version. */
export type GuardFacts = Pick<FileContext, "facts" | "withheldFacts">;
import {
  calleeName,
  classChainOf,
  constValue,
  declaredAs,
  decoratorCall,
  isFrom,
  literalText,
  locationOf,
  oneLine,
  originOf,
  unwrapped,
} from "./nest.js";
import type {
  Authenticates,
  GuardRef,
  KeyRead,
  MarkedGuard,
  MetaKey,
  MarkValue,
  MetaMark,
  PackageMark,
  UnreadMark,
  UserRead,
} from "./model.js";
import { assignedKeys, guardProofsOf, handleRequestOf, isGetRequest } from "./read-user.js";

const USE_GUARDS: ReadonlySet<string> = new Set(["UseGuards"]);
const SET_METADATA: ReadonlySet<string> = new Set(["SetMetadata"]);
const APPLY_DECORATORS: ReadonlySet<string> = new Set(["applyDecorators"]);
const AUTH_GUARD: ReadonlySet<string> = new Set(["AuthGuard"]);
const REFLECTOR_READS: ReadonlySet<string> = new Set([
  "get",
  "getAllAndOverride",
  "getAllAndMerge",
]);
const CREATE_DECORATOR: ReadonlySet<string> = new Set(["createDecorator"]);
/** The type `Reflector.createDecorator()` returns, as a package's declarations name it. */
const REFLECTABLE_DECORATOR: ReadonlySet<string> = new Set(["ReflectableDecorator"]);
const REQUEST_PARAMS: ReadonlySet<string> = new Set(["Req", "Request"]);
const CREATE_PARAM_DECORATOR: ReadonlySet<string> = new Set(["createParamDecorator"]);

/** The marker property a project interface declares for a guard that authenticates. */
const AUTHENTICATES = "__authenticates";

/** How deep project decorators and base classes are followed. */
const MAX_DEPTH = 4;

function idOf(node: ts.Node): string {
  return `d:${node.getSourceFile().fileName}:${String(node.getStart())}`;
}

/** The key `SetMetadata(key, …)` sets or `reflector.get(key, …)` reads; undefined when unread. */
export function metaKeyOf(types: TypeQueries, node: ts.Expression): MetaKey | undefined {
  const bare = unwrapped(node);
  const text = literalText(bare);
  if (text !== undefined) return { id: `s:${text}`, text: oneLine(bare), value: text };
  if (!ts.isIdentifier(bare) && !ts.isPropertyAccessExpression(bare)) return undefined;
  const name = ts.isPropertyAccessExpression(bare) ? bare.name : bare;
  const origin = originOf(types, name);
  // A package's constant: the config's `facts` name it by the package and its exported name.
  const exported =
    origin.kind === "package" ? { package: origin.package, name: origin.name } : undefined;
  const held = constValue(types, bare);
  const value = held === undefined ? undefined : literalText(held);
  if (value !== undefined) {
    return {
      id: `s:${value}`,
      text: oneLine(bare),
      value,
      ...(exported === undefined ? {} : { exported }),
    };
  }
  if (exported !== undefined && isPackageCreatedDecorator(types, name)) {
    // `reflector.get(HasPermissions, …)`: the package's decorator is the key its calls set.
    // Named as the key it is (`KitScopes`), not as what a decorator sets.
    return {
      id: decoratorId(exported.package, exported.name),
      text: oneLine(bare),
      value: null,
      exported,
    };
  }
  if (exported !== undefined) {
    return {
      id: `p:${exported.package}:${exported.name}`,
      text: oneLine(bare),
      value: null,
      exported,
    };
  }
  const found = declaredAs(types, name);
  return found.kind === "own" && holdsOneValue(found.node)
    ? { id: idOf(found.node), text: oneLine(bare), value: null }
    : undefined;
}

/**
 * Whether a declaration of the project holds one value for the whole run, so a key read from it
 * is the key set from it: a `const` at the top of a module (`const KEY = Symbol()`), an enum
 * member, a class. A parameter, a `let`, or a `const` in a function holds a value made at run
 * time (`const key = keyOf(type)`), which is not read.
 */
function holdsOneValue(node: ts.Node): boolean {
  if (ts.isParameter(node) || ts.isBindingElement(node)) return false;
  if (!ts.isVariableDeclaration(node)) return true;
  const list = node.parent;
  if (!ts.isVariableDeclarationList(list) || (list.flags & ts.NodeFlags.Const) === 0) return false;
  const statement = list.parent;
  return (
    ts.isVariableStatement(statement) &&
    (ts.isSourceFile(statement.parent) || ts.isModuleBlock(statement.parent))
  );
}

/** `X.createDecorator<T>()` from `Reflector`: the decorator is its own key. */
function isCreatedDecorator(types: TypeQueries, declaration: ts.Node): boolean {
  if (!ts.isVariableDeclaration(declaration) || declaration.initializer === undefined) return false;
  const init = unwrapped(declaration.initializer);
  return (
    ts.isCallExpression(init) &&
    isFrom(types, calleeName(init.expression), "@nestjs/core", CREATE_DECORATOR) !== undefined
  );
}

/**
 * Whether `name` names a package's `const` typed `ReflectableDecorator` from `@nestjs/core`: a
 * decorator made with `Reflector.createDecorator()`, which is its own key.
 */
function isPackageCreatedDecorator(types: TypeQueries, name: ts.Node): boolean {
  const symbol = types.symbolAt(name);
  const declared = symbol === undefined ? undefined : types.declarationOf(symbol);
  const node = declared?.node;
  if (node === undefined || !ts.isVariableDeclaration(node) || node.type === undefined) {
    return false;
  }
  const type = node.type;
  const written = ts.isTypeReferenceNode(type)
    ? type.typeName
    : ts.isImportTypeNode(type)
      ? type.qualifier
      : undefined;
  const last = written !== undefined && ts.isQualifiedName(written) ? written.right : written;
  return (
    last !== undefined && isFrom(types, last, "@nestjs/core", REFLECTABLE_DECORATOR) !== undefined
  );
}

/**
 * The value a metadata decorator sets, from the argument as written: its literal type, so a
 * `const` holding `true` reads as `true` and a `boolean` parameter is not read. No argument is not
 * read: what a decorator made with `Reflector.createDecorator()` sets then, no contract states.
 */
function markValueOf(types: TypeQueries, argument: ts.Expression | undefined): MarkValue {
  if (argument === undefined) return "unread";
  const literals = types.literalsOf(argument);
  if (literals === "not-finite" || literals.length === 0) return "unread";
  if (literals.every((one) => one.value === true)) return "true";
  return literals.every((one) => !one.value) ? "falsy" : "unread";
}

/** The function a project decorator name declares, or undefined when it is not one. */
function functionOf(node: ts.Node): ts.FunctionLikeDeclaration | undefined {
  if (ts.isFunctionDeclaration(node)) return node;
  if (ts.isVariableDeclaration(node) && node.initializer !== undefined) {
    const value = unwrapped(node.initializer);
    if (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) return value;
  }
  return undefined;
}

/**
 * The guards and marks a decorator expression adds, as `written` names it on the route.
 * `unread`: the metadata decorators whose key is not read (`UnreadMark`); `packaged`: the
 * decorators that call a function of a package whose body is not read (`PackageMark`).
 */
type Added = {
  guards: GuardRef[];
  marks: MetaMark[];
  unread: UnreadMark[];
  packaged: PackageMark[];
};

const NOTHING_ADDED: Added = { guards: [], marks: [], unread: [], packaged: [] };

/**
 * `asDecorator`: `expression` is applied as a decorator (written on the class or method, or an
 * argument of `applyDecorators`), not a call inside a project decorator's body.
 */
function decoratorAdds(
  types: TypeQueries,
  expression: ts.Expression,
  written: string,
  at: ts.Node,
  depth: number,
  facts: GuardFacts,
  asDecorator: boolean,
): Added {
  const call = ts.isCallExpression(expression) ? expression : undefined;
  const callee = calleeName(call?.expression ?? expression);
  if (isFrom(types, callee, "@nestjs/common", USE_GUARDS) !== undefined) {
    return {
      ...NOTHING_ADDED,
      guards: (call?.arguments ?? []).map((one) => guardOf(types, one, facts)),
    };
  }
  if (isFrom(types, callee, "@nestjs/common", SET_METADATA) !== undefined) {
    const first = call?.arguments[0];
    const key = first === undefined ? undefined : metaKeyOf(types, first);
    if (key === undefined) {
      return { ...NOTHING_ADDED, unread: [{ written, location: locationOf(at), decorator: null }] };
    }
    const value = markValueOf(types, call?.arguments[1]);
    return { ...NOTHING_ADDED, marks: [{ key, value, written, location: locationOf(at) }] };
  }
  if (isFrom(types, callee, "@nestjs/common", APPLY_DECORATORS) !== undefined) {
    return merged(
      (call?.arguments ?? []).map((one) =>
        decoratorAdds(types, unwrapped(one), written, at, depth + 1, facts, true),
      ),
    );
  }
  const found = declaredAs(types, callee);
  if (found.kind === "unknown" && asDecorator && call !== undefined) {
    // A package the pack does not read: what its decorator sets is not known.
    const origin = originOf(types, callee);
    if (origin.kind !== "package") return NOTHING_ADDED;
    if (isPackageCreatedDecorator(types, callee)) {
      // Made with `Reflector.createDecorator()`: the decorator is the key, and what it sets is known.
      const key: MetaKey = {
        id: decoratorId(origin.package, origin.name),
        text: origin.name,
        value: null,
      };
      const value = markValueOf(types, call.arguments[0]);
      return { ...NOTHING_ADDED, marks: [{ key, value, written, location: locationOf(at) }] };
    }
    return {
      ...NOTHING_ADDED,
      packaged: [{ name: origin.name, package: origin.package, written, location: locationOf(at) }],
    };
  }
  if (found.kind !== "own") return NOTHING_ADDED;
  if (depth > MAX_DEPTH) {
    // A project decorator past the limit may add a guard: the route's guards are not read.
    return {
      ...NOTHING_ADDED,
      guards: [
        {
          kind: "unread",
          written,
          location: locationOf(at),
          reason: `stateward follows decorators up to ${String(MAX_DEPTH)} levels`,
        },
      ],
    };
  }
  if (isCreatedDecorator(types, found.node)) {
    // Its own key, matched by its declaration.
    return {
      ...NOTHING_ADDED,
      marks: [
        {
          key: { id: idOf(found.node), text: found.name, value: null },
          value: markValueOf(types, call?.arguments[0]),
          written,
          location: locationOf(at),
        },
      ],
    };
  }
  const body = functionOf(found.node)?.body;
  if (body === undefined) return NOTHING_ADDED;
  const parts: Added[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      // What the project decorator returns is applied as a decorator; other calls are not.
      const returned =
        (!ts.isBlock(body) && node === unwrapped(body)) ||
        ts.isReturnStatement(wrapperOf(node).parent);
      const inner = decoratorAdds(types, node, written, at, depth + 1, facts, returned);
      if (
        inner.guards.length > 0 ||
        inner.marks.length > 0 ||
        inner.unread.length > 0 ||
        inner.packaged.length > 0
      ) {
        parts.push(inner);
        return;
      }
    }
    if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit);
  };
  visit(body);
  const all = merged(parts);
  // A key this decorator's body sets that is not read is named by this decorator.
  return {
    ...all,
    unread: all.unread.map((one) => ({ ...one, decorator: one.decorator ?? found.name })),
  };
}

function merged(parts: readonly Added[]): Added {
  return {
    guards: parts.flatMap((part) => part.guards),
    marks: parts.flatMap((part) => part.marks),
    unread: parts.flatMap((part) => part.unread),
    packaged: parts.flatMap((part) => part.packaged),
  };
}

/** The guards and marks of a class or method's own decorators. */
export function decoratedWith(
  types: TypeQueries,
  node: ts.HasDecorators,
  facts: GuardFacts,
): Added {
  return merged(
    (ts.getDecorators(node) ?? []).map((decorator) => {
      const text = oneLine(decorator);
      return decoratorAdds(
        types,
        decorator.expression,
        text.startsWith("@") ? text : `@${text}`,
        decorator,
        0,
        facts,
        true,
      );
    }),
  );
}

/** A controller's guards and marks, with those of its project base classes (Nest reads them too). */
export function classDecoratedWith(
  types: TypeQueries,
  node: ts.ClassDeclaration,
  facts: GuardFacts,
): Added {
  const chain = classChainOf(types, node);
  if (chain.kind === "unread") {
    const own = decoratedWith(types, node, facts);
    return {
      guards: [
        ...own.guards,
        {
          kind: "unread",
          written: node.name?.text ?? "the controller",
          location: locationOf(node.name ?? node),
          reason: chain.reason,
        },
      ],
      marks: own.marks,
      unread: own.unread,
      packaged: own.packaged,
    };
  }
  return merged([...chain.value.classes].reverse().map((one) => decoratedWith(types, one, facts)));
}

/** `AuthGuard("jwt")`: the strategy name, or null when it is not a literal. */
function strategyOf(call: ts.CallExpression): string | null {
  return literalText(call.arguments[0]) ?? null;
}

function isAuthGuardCall(types: TypeQueries, node: ts.Expression): node is ts.CallExpression {
  return (
    ts.isCallExpression(node) &&
    isFrom(types, calleeName(node.expression), "@nestjs/passport", AUTH_GUARD) !== undefined
  );
}

/** A guard as written in `@UseGuards(…)`, `useGlobalGuards(…)` or an `APP_GUARD` provider. */
export function guardOf(types: TypeQueries, argument: ts.Expression, facts: GuardFacts): GuardRef {
  const written = oneLine(argument);
  let bare = unwrapped(argument);
  if (ts.isNewExpression(bare)) bare = unwrapped(bare.expression);
  const passport = isAuthGuardCall(types, bare) ? bare : undefined;
  const origin = originOf(types, calleeName(passport === undefined ? bare : passport.expression));
  switch (origin.kind) {
    case "own": {
      if (!ts.isClassDeclaration(origin.node))
        return { kind: "unread", written, location: locationOf(argument), reason: null };
      const read = guardClass(types, origin.node);
      if (read.kind === "unread") {
        return { kind: "unread", written, location: locationOf(argument), reason: read.reason };
      }
      return {
        kind: "class",
        name: origin.name,
        authenticates: read.authenticates,
        strategy: read.strategy,
        reads: read.reads,
        written,
        location: locationOf(origin.node.name ?? origin.node),
        id: idOf(origin.node),
        package: null,
        key: null,
        user: handleRequestOf(types, origin.node),
        assigns: assignedKeys(origin.node),
      };
    }
    case "package": {
      // The config's `facts` line for the guard, else the packages known not to authenticate.
      const found = declarationFactOf(
        { facts: facts.facts, withheldFacts: facts.withheldFacts, types },
        { node: origin.declaration },
      );
      // The config's line, left out for the version the project runs: not checked, with why.
      const left = found?.kind === "unread" ? found : undefined;
      const fact = found?.kind === "fact" ? found.fact : undefined;
      const says = fact?.authenticates;
      const reference = passport === undefined ? bare : calleeName(passport.expression);
      const key = factKeyOf(types, { node: origin.declaration }, reference);
      const withheld = left === undefined ? null : { reason: left.reason, hint: left.hint ?? "" };
      // `AuthGuard("jwt")` states nothing by itself: Nest sets the user, the project says whether
      // that authenticates.
      if (passport !== undefined && says === undefined) {
        return {
          kind: "passport",
          strategy: strategyOf(passport),
          written,
          location: locationOf(argument),
          key,
          withheld,
        };
      }
      return says !== undefined
        ? {
            kind: "class",
            name: origin.name,
            authenticates: says ? "marked" : "no",
            strategy: passport === undefined ? null : strategyOf(passport),
            // A guard of a package is left out of what guards read: its code is not read.
            reads: [],
            written,
            location: locationOf(argument),
            id: `p:${origin.package}:${origin.name}`,
            package: origin.package,
            key,
            user: null,
            assigns: [],
          }
        : {
            kind: "package",
            name: origin.name,
            package: origin.package,
            key,
            written,
            location: locationOf(argument),
            withheld,
          };
    }
    case "unknown":
      return { kind: "unread", written, location: locationOf(argument), reason: null };
    default: {
      const unreachable: never = origin;
      return unreachable;
    }
  }
}

/** The key a package's decorator made with `Reflector.createDecorator()` is: the decorator itself. */
function decoratorId(packageName: string, name: string): string {
  return `f:${packageName}:${name}`;
}

type GuardClassRead = { authenticates: Authenticates; strategy: string | null; reads: KeyRead[] };

/** Whether a type the class implements declares `__authenticates`. */
function implementsMarker(types: TypeQueries, node: ts.ClassDeclaration): boolean {
  return markerOf(types, node) !== undefined;
}

/** The interface of the project that marks a guard class as authenticating, as written. */
function markerOf(
  types: TypeQueries,
  node: ts.ClassDeclaration,
): ts.ExpressionWithTypeArguments | undefined {
  const implemented = (node.heritageClauses ?? [])
    .filter((clause) => clause.token === ts.SyntaxKind.ImplementsKeyword)
    .flatMap((clause) => clause.types);
  return implemented.find((written) => {
    const found = declaredAs(types, written.expression);
    if (found.kind !== "own") return false;
    // `interface A { … }`, `type A = { … }`, or `type A = { … } & object` (the form a class
    // can implement: TypeScript rejects a type whose properties are all optional, TS2559).
    const literals = ts.isInterfaceDeclaration(found.node)
      ? [found.node.members]
      : ts.isTypeAliasDeclaration(found.node)
        ? (ts.isIntersectionTypeNode(found.node.type)
            ? [...found.node.type.types]
            : [found.node.type]
          ).flatMap((one) => (ts.isTypeLiteralNode(one) ? [one.members] : []))
        : [];
    return literals.some((members) =>
      members.some((member) => member.name?.getText() === AUTHENTICATES),
    );
  });
}

/** A guard class marked as authenticating, with whether it sets `request.user` before it lets a request through. */
export function markedGuardOf(
  types: TypeQueries,
  node: ts.ClassDeclaration,
): MarkedGuard | undefined {
  const marker = markerOf(types, node);
  if (marker === undefined || node.name === undefined) return undefined;
  return {
    id: idOf(node),
    name: node.name.text,
    location: locationOf(node.name),
    marker: oneLine(marker.expression),
    proofs: guardProofsOf(types, node),
  };
}

/** A guard class: whether it authenticates, through its base classes, and the keys it reads. */
function guardClass(
  types: TypeQueries,
  node: ts.ClassDeclaration,
): ({ kind: "read" } & GuardClassRead) | Unread {
  const chain = classChainOf(types, node);
  if (chain.kind === "unread") return chain;
  const { classes, base } = chain.value;
  const reads = [...classes].reverse().flatMap((one) => keyReads(types, one));
  const marked = classes.some((one) => implementsMarker(types, one));
  const passport = base !== undefined && isAuthGuardCall(types, base) ? base : undefined;
  return {
    kind: "read",
    authenticates: marked ? "marked" : passport !== undefined ? "passport" : "no",
    strategy: passport === undefined ? null : strategyOf(passport),
    reads,
  };
}

const LEVELS: ReadonlySet<string> = new Set(["getHandler", "getClass"]);

/** The levels a `Reflector` read names: `context.getHandler()`, `context.getClass()`. */
function levelsOf(
  types: TypeQueries,
  node: ts.Expression | undefined,
): { handler: boolean; class: boolean } {
  const bare = node === undefined ? undefined : unwrapped(node);
  const targets =
    bare === undefined ? [] : ts.isArrayLiteralExpression(bare) ? [...bare.elements] : [bare];
  const names = targets.map((target) => {
    const bare = unwrapped(target);
    return ts.isCallExpression(bare) && ts.isPropertyAccessExpression(bare.expression)
      ? (isFrom(types, bare.expression.name, "@nestjs/common", LEVELS) ?? "")
      : "";
  });
  return { handler: names.includes("getHandler"), class: names.includes("getClass") };
}

/** Every `reflector.get(key, …)` and `getAllAnd*(key, […])` in a class's methods. */
/** `node` without parentheses, `!`, `as` and `!` assertions around it, upwards: its outermost wrapper. */
function wrapperOf(node: ts.Node): ts.Node {
  let at = node;
  while (
    ts.isParenthesizedExpression(at.parent) ||
    ts.isAsExpression(at.parent) ||
    ts.isNonNullExpression(at.parent) ||
    (ts.isPrefixUnaryExpression(at.parent) && at.parent.operator === ts.SyntaxKind.ExclamationToken)
  ) {
    at = at.parent;
  }
  return at;
}

/** Whether a statement is `return true` or `{ return true; }`. */
function returnsTrue(statement: ts.Statement): boolean {
  const only =
    ts.isBlock(statement) && statement.statements.length === 1
      ? statement.statements[0]
      : statement;
  return (
    only !== undefined &&
    ts.isReturnStatement(only) &&
    only.expression?.kind === ts.SyntaxKind.TrueKeyword
  );
}

/** Whether a value decides an early way through: `if (value) return true`, or `return value || …`. */
function decides(value: ts.Node): boolean {
  const at = wrapperOf(value);
  const parent = at.parent;
  if (ts.isIfStatement(parent) && parent.expression === at)
    return returnsTrue(parent.thenStatement);
  return (
    ts.isBinaryExpression(parent) &&
    parent.operatorToken.kind === ts.SyntaxKind.BarBarToken &&
    parent.left === at &&
    ts.isReturnStatement(wrapperOf(parent).parent)
  );
}

/**
 * Whether a `Reflector` read lets the request through by itself: its value (or a `const` holding
 * it) decides `if (…) return true` or `return … || …`. That is how a guard reads a public mark.
 */
function letsThrough(read: ts.CallExpression): boolean {
  if (decides(read)) return true;
  const holder = wrapperOf(read).parent;
  if (!ts.isVariableDeclaration(holder) || !ts.isIdentifier(holder.name)) return false;
  const name = holder.name.text;
  const body = ts.findAncestor(holder, ts.isFunctionLike);
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isIdentifier(node) && node.text === name && node !== holder.name && decides(node)) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  if (body !== undefined) ts.forEachChild(body, visit);
  return found;
}

function keyReads(types: TypeQueries, node: ts.ClassDeclaration): KeyRead[] {
  const reads: KeyRead[] = [];
  const visit = (child: ts.Node): void => {
    if (ts.isCallExpression(child) && ts.isPropertyAccessExpression(child.expression)) {
      const call = isFrom(types, child.expression.name, "@nestjs/core", REFLECTOR_READS);
      const first = child.arguments[0];
      const key = first === undefined ? undefined : metaKeyOf(types, first);
      if (
        key !== undefined &&
        (call === "get" || call === "getAllAndOverride" || call === "getAllAndMerge")
      ) {
        reads.push({
          key,
          call,
          ...levelsOf(types, child.arguments[1]),
          lets: letsThrough(child),
        });
      }
    }
    ts.forEachChild(child, visit);
  };
  for (const member of node.members) visit(member);
  return reads;
}

/**
 * The request properties a function body reads on the request it gets with `getRequest()`, other
 * than the input (`body`, `query`, `params`, `headers`), sorted.
 */
function requestKeysRead(types: TypeQueries, body: ts.Node): string[] {
  const keys = new Set<string>();
  const fromRequest = (node: ts.Expression): boolean => isGetRequest(types, unwrapped(node));
  const requests = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined &&
      fromRequest(node.initializer)
    ) {
      requests.add(node.name.text);
    }
    if (ts.isPropertyAccessExpression(node) && !INPUT.has(node.name.text)) {
      const object = unwrapped(node.expression);
      if (fromRequest(object) || (ts.isIdentifier(object) && requests.has(object.text))) {
        keys.add(node.name.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
  return [...keys].sort();
}

/** The request members that are the request's input, not a value a guard or middleware sets. */
const INPUT: ReadonlySet<string> = new Set(["body", "query", "params", "headers"]);

/** The request properties a project parameter decorator's factory reads (`createParamDecorator`). */
function decoratorReadKeys(types: TypeQueries, callee: ts.Node): string[] {
  const found = declaredAs(types, callee);
  if (found.kind !== "own" || !ts.isVariableDeclaration(found.node)) return [];
  const init = found.node.initializer === undefined ? undefined : unwrapped(found.node.initializer);
  if (
    init === undefined ||
    !ts.isCallExpression(init) ||
    isFrom(types, calleeName(init.expression), "@nestjs/common", CREATE_PARAM_DECORATOR) ===
      undefined
  ) {
    return [];
  }
  const factory = init.arguments[0] === undefined ? undefined : unwrapped(init.arguments[0]);
  return factory !== undefined && (ts.isArrowFunction(factory) || ts.isFunctionExpression(factory))
    ? requestKeysRead(types, factory.body)
    : [];
}

/**
 * Where a handler reads a property of the request that is not its input: `req.user` on its
 * `@Req()` parameter, or a decorator returning one. Which property is the user is decided for the
 * project (Passport's `property`).
 */
export function userReadsOf(types: TypeQueries, method: ts.MethodDeclaration): UserRead[] {
  const reads: UserRead[] = [];
  const requests = new Set<string>();
  for (const parameter of method.parameters) {
    for (const decorator of ts.getDecorators(parameter) ?? []) {
      const call = decoratorCall(decorator);
      const callee = calleeName(call?.expression ?? decorator.expression);
      if (isFrom(types, callee, "@nestjs/common", REQUEST_PARAMS) !== undefined) {
        if (ts.isIdentifier(parameter.name)) requests.add(parameter.name.text);
        continue;
      }
      const text = oneLine(decorator);
      for (const key of decoratorReadKeys(types, callee)) {
        reads.push({
          written: text.startsWith("@") ? text : `@${text}`,
          key,
          location: locationOf(parameter.name),
        });
      }
    }
  }
  if (requests.size > 0 && method.body !== undefined) {
    const visit = (node: ts.Node): void => {
      if (ts.isPropertyAccessExpression(node) && !INPUT.has(node.name.text)) {
        const object = unwrapped(node.expression);
        if (ts.isIdentifier(object) && requests.has(object.text)) {
          const declared = declaredAs(types, object);
          if (declared.kind === "own" && ts.isParameter(declared.node)) {
            reads.push({ written: oneLine(node), key: node.name.text, location: locationOf(node) });
            return;
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(method.body);
  }
  return reads;
}
