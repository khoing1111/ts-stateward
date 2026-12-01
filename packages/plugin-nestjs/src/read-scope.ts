// Reads what decides a provider's scope (model.ts `ProviderClass`, `TokenProvider`): the scope its
// `@Injectable` writes, its constructor dependencies, and what Nest needs to keep a singleton
// (a Passport strategy, `@Cron`, a gateway, lifecycle hooks), as the docs of its version state it.
import ts from "@stateward/core/typescript";
import { SHUTDOWN_HOOKS, SINGLETON_HOOKS, SINGLETON_ONLY, versioned } from "./facts.js";
import type { SingletonReason } from "./facts.js";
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
import { stateWritesOf } from "./read-state.js";
import type {
  Dependency,
  ProviderClass,
  ShutdownClass,
  ScopeRead,
  SingletonKind,
  TokenProvider,
} from "./model.js";

const INJECTABLE: ReadonlySet<string> = new Set(["Injectable"]);
const INJECT: ReadonlySet<string> = new Set(["Inject"]);
const PASSPORT_STRATEGY: ReadonlySet<string> = new Set(["PassportStrategy"]);
const SCHEDULE: ReadonlySet<string> = new Set(["Cron"]);
const PROCESSOR: ReadonlySet<string> = new Set(["Processor"]);
const GATEWAY: ReadonlySet<string> = new Set(["WebSocketGateway"]);
const REQUEST: ReadonlySet<string> = new Set(["REQUEST"]);
const CONTEXT: ReadonlySet<string> = new Set(["CONTEXT"]);

/** A class's id across files: its declaration. */
export function classId(node: ts.Node): string {
  return `d:${node.getSourceFile().fileName}:${String(node.getStart())}`;
}

/** The key a token is matched by: a string's value, or the declaration a name resolves to. */
function tokenKey(types: TypeQueries, node: ts.Expression): string | undefined {
  const bare = unwrapped(node);
  const text = literalText(bare);
  if (text !== undefined) return `s:${text}`;
  const found = originOf(types, calleeName(bare));
  if (found.kind === "own") return classId(found.node);
  return found.kind === "package" ? packageKey(found.package, found.name) : undefined;
}

/** The key of a class from a package, as a token: `p:ioredis:Redis`. */
function packageKey(pkg: string, name: string): string {
  return `p:${pkg}:${name}`;
}

/**
 * A class from a package the pack does not know, injected by its type. Nest's packages (and
 * TypeORM through `@nestjs/typeorm`) provide their classes as singletons, and `REQUEST` is read on
 * its own; any other package's provider scope is not readable.
 */
function packageClass(
  types: TypeQueries,
  written: ts.TypeReferenceNode,
): Extract<Dependency, { kind: "package" }> | undefined {
  const symbol = types.symbolAt(written.typeName);
  const declaration = symbol === undefined ? undefined : types.declarationOf(symbol);
  if (declaration === undefined || types.isOwnFile(declaration.file)) return undefined;
  if (!ts.isClassDeclaration(declaration.node)) return undefined;
  const pkg = types.packageOf(declaration.file);
  if (pkg === undefined || declaredAs(types, written.typeName).kind === "package") return undefined;
  const name = oneLine(written.typeName);
  return {
    kind: "package",
    key: packageKey(pkg, name),
    name,
    package: pkg,
    location: locationOf(written),
  };
}

/** A parameter decorator of one of Nest's packages (`@InjectRepository(User)`): that package provides it. */
function injectedByNest(types: TypeQueries, node: ts.ParameterDeclaration): boolean {
  return (ts.getDecorators(node) ?? []).some((decorator) => {
    const call = decoratorCall(decorator);
    const origin = originOf(types, calleeName(call?.expression ?? decorator.expression));
    // The package is where the decorator is declared (`originOf`), not a name written in the code;
    // the prefix only says the declaration belongs to Nest's own packages, which inject it.
    return origin.kind === "package" && origin.package.startsWith("@nestjs/");
  });
}

function isRequestToken(types: TypeQueries, node: ts.Expression): boolean {
  const callee = calleeName(unwrapped(node));
  return (
    isFrom(types, callee, "@nestjs/core", REQUEST) !== undefined ||
    isFrom(types, callee, "@nestjs/graphql", CONTEXT) !== undefined
  );
}

/** `scope: Scope.REQUEST` and `durable: true` in an object literal. */
function scopeIn(object: ts.ObjectLiteralExpression | undefined): ScopeRead {
  let declared: ScopeRead["declared"] = null;
  let durable = false;
  for (const property of object?.properties ?? []) {
    if (!ts.isPropertyAssignment(property)) continue;
    const name = property.name.getText();
    const value = unwrapped(property.initializer);
    if (name === "scope" && ts.isPropertyAccessExpression(value)) {
      const member = value.name.text;
      declared =
        member === "REQUEST"
          ? "request"
          : member === "TRANSIENT"
            ? "transient"
            : member === "DEFAULT"
              ? "default"
              : declared;
    }
    if (name === "durable" && value.kind === ts.SyntaxKind.TrueKeyword) durable = true;
  }
  return { declared, durable };
}

function objectArgument(
  call: ts.CallExpression | undefined,
): ts.ObjectLiteralExpression | undefined {
  const first = call?.arguments[0] === undefined ? undefined : unwrapped(call.arguments[0]);
  return first !== undefined && ts.isObjectLiteralExpression(first) ? first : undefined;
}

function decoratorNamed(
  types: TypeQueries,
  node: ts.HasDecorators,
  pkg: Parameters<typeof isFrom>[2],
  names: ReadonlySet<string>,
): { name: string; call: ts.CallExpression | undefined } | undefined {
  for (const decorator of ts.getDecorators(node) ?? []) {
    const call = decoratorCall(decorator);
    const name = isFrom(types, calleeName(call?.expression ?? decorator.expression), pkg, names);
    if (name !== undefined) return { name, call };
  }
  return undefined;
}

const FORWARD_REF: ReadonlySet<string> = new Set(["forwardRef"]);

/** `forwardRef(() => X)` → `X`: the token Nest resolves; any other token as written. */
function forwarded(
  types: TypeQueries,
  token: ts.Expression | undefined,
): ts.Expression | undefined {
  const bare = token === undefined ? undefined : unwrapped(token);
  if (
    bare === undefined ||
    !ts.isCallExpression(bare) ||
    isFrom(types, calleeName(bare.expression), "@nestjs/common", FORWARD_REF) === undefined
  ) {
    return token;
  }
  const factory = bare.arguments[0] === undefined ? undefined : unwrapped(bare.arguments[0]);
  return factory !== undefined && ts.isArrowFunction(factory) && !ts.isBlock(factory.body)
    ? factory.body
    : token;
}

/** A constructor parameter or property, as a dependency; undefined when it injects nothing the pack follows. */
function dependencyOf(
  types: TypeQueries,
  node: ts.ParameterDeclaration | ts.PropertyDeclaration,
): Dependency | undefined {
  const inject = decoratorNamed(types, node, "@nestjs/common", INJECT);
  const token = forwarded(types, inject?.call?.arguments[0]);
  if (token !== undefined) {
    if (isRequestToken(types, token)) return { kind: "request", written: oneLine(token) };
    const found = declaredAs(types, calleeName(unwrapped(token)));
    if (found.kind === "own" && ts.isClassDeclaration(found.node)) {
      return { kind: "class", id: classId(found.node), name: found.name };
    }
    // A token from a package the pack knows (a module's own provider) is a singleton unless it is `REQUEST`.
    if (found.kind === "package") return undefined;
    const key = tokenKey(types, token);
    return { kind: "token", key: key ?? "", written: oneLine(token), location: locationOf(token) };
  }
  if (inject !== undefined || ts.isPropertyDeclaration(node)) return undefined;
  const written = node.type;
  if (written === undefined || !ts.isTypeReferenceNode(written)) return undefined;
  const found = declaredAs(types, written.typeName);
  if (found.kind === "own" && ts.isClassDeclaration(found.node)) {
    return { kind: "class", id: classId(found.node), name: found.name };
  }
  return injectedByNest(types, node) ? undefined : packageClass(types, written);
}

function baseOf(types: TypeQueries, node: ts.ClassDeclaration): ts.Expression | undefined {
  const written = node.heritageClauses?.find(
    (clause) => clause.token === ts.SyntaxKind.ExtendsKeyword,
  )?.types[0]?.expression;
  return written === undefined ? undefined : unwrapped(written);
}

/**
 * The constructor Nest reads the dependencies of: the class's own, else its nearest project base
 * class's; unread when the base classes are followed past the limit.
 */
function constructorOf(
  types: TypeQueries,
  node: ts.ClassDeclaration,
): { kind: "read"; constructor: ts.ConstructorDeclaration | undefined } | Unread {
  const chain = classChainOf(types, node);
  if (chain.kind === "unread") return chain;
  for (const at of chain.value.classes) {
    const own = at.members.find(ts.isConstructorDeclaration);
    if (own !== undefined) return { kind: "read", constructor: own };
  }
  return { kind: "read", constructor: undefined };
}

/** An injectable class (or a gateway, a processor, a strategy), read; undefined for any other class. */
export function providerOf(
  types: TypeQueries,
  node: ts.ClassDeclaration,
): ProviderClass | undefined {
  if (node.name === undefined) return undefined;
  const injectable = decoratorNamed(types, node, "@nestjs/common", INJECTABLE);
  const base = baseOf(types, node);
  const strategy =
    base !== undefined &&
    ts.isCallExpression(base) &&
    isFrom(types, calleeName(base.expression), "@nestjs/passport", PASSPORT_STRATEGY) !== undefined;
  const processor =
    decoratorNamed(types, node, "@nestjs/bull", PROCESSOR) ??
    decoratorNamed(types, node, "@nestjs/bullmq", PROCESSOR);
  const gateway = decoratorNamed(types, node, "@nestjs/websockets", GATEWAY);
  if (injectable === undefined && !strategy && processor === undefined && gateway === undefined) {
    return undefined;
  }
  const scope = scopeIn(objectArgument(injectable?.call));
  const kinds: SingletonKind[] = [];
  let unstated: ProviderClass["unstated"] = null;
  const file = node.getSourceFile().fileName;
  // Each reason counts where the docs of the project's NestJS version state it.
  const needs = (reason: SingletonReason, kind: SingletonKind): void => {
    const stated = versioned(SINGLETON_ONLY[reason], file);
    if (stated.kind === "known") {
      if (stated.value) kinds.push(kind);
      return;
    }
    unstated ??= {
      what: SINGLETON_ONLY[reason].what,
      reason: stated.reason,
      hint: stated.hint ?? "install `@nestjs/common`",
    };
  };
  if (strategy) needs("strategy", { kind: "strategy" });
  for (const member of node.members) {
    if (!ts.isMethodDeclaration(member)) continue;
    const schedule = decoratorNamed(types, member, "@nestjs/schedule", SCHEDULE);
    if (schedule !== undefined) needs("cron", { kind: "schedule", decorator: `@${schedule.name}` });
  }
  if (gateway !== undefined) needs("gateway", { kind: "gateway" });
  for (const hook of SINGLETON_HOOKS.names) {
    if (
      node.members.some(
        (member) => ts.isMethodDeclaration(member) && member.name.getText() === hook,
      )
    ) {
      needs("hook", { kind: "hook", name: hook });
    }
  }
  if (scope.declared === "default") needs("declared-default", { kind: "declared-default" });
  const constructor = constructorOf(types, node);
  const properties = node.members.filter(ts.isPropertyDeclaration);
  const parameters = constructor.kind === "read" ? (constructor.constructor?.parameters ?? []) : [];
  const dependencies: Dependency[] = [...parameters, ...properties].flatMap(
    (one) => dependencyOf(types, one) ?? [],
  );
  if (constructor.kind === "unread") {
    dependencies.push({
      kind: "unread",
      reason: constructor.reason,
      location: constructor.location ?? locationOf(node.name),
    });
  }
  return {
    id: classId(node),
    name: node.name.text,
    location: locationOf(node.name),
    scope,
    dependencies,
    kinds,
    unstated,
    state: stateWritesOf(types, node),
  };
}

const NEST_CLASSES: ReadonlySet<string> = new Set(["Injectable", "Module", "Controller"]);

/**
 * A provider, module or controller with a shutdown hook; undefined for any other class.
 * `provider`: `providerOf` read the class as one (a strategy, a gateway, a processor).
 */
export function shutdownClassOf(
  types: TypeQueries,
  node: ts.ClassDeclaration,
  provider: boolean,
): ShutdownClass | undefined {
  if (node.name === undefined) return undefined;
  const hooks = SHUTDOWN_HOOKS.flatMap((hook) => {
    const method = node.members.find(
      (member): member is ts.MethodDeclaration =>
        ts.isMethodDeclaration(member) && member.name.getText() === hook,
    );
    return method === undefined ? [] : [{ name: hook, location: locationOf(method.name) }];
  });
  if (hooks.length === 0) return undefined;
  const nest =
    provider || decoratorNamed(types, node, "@nestjs/common", NEST_CLASSES) !== undefined;
  return nest ? { name: node.name.text, location: locationOf(node.name), hooks } : undefined;
}

const APP_TOKENS: ReadonlySet<string> = new Set([
  "APP_GUARD",
  "APP_PIPE",
  "APP_INTERCEPTOR",
  "APP_FILTER",
]);

/** `{ provide: TOKEN, useClass | useExisting | useValue | useFactory }`, read for its scope. */
export function tokenProviderOf(
  types: TypeQueries,
  node: ts.ObjectLiteralExpression,
): TokenProvider | undefined {
  const property = (name: string): ts.Expression | undefined =>
    node.properties.find(
      (one): one is ts.PropertyAssignment =>
        ts.isPropertyAssignment(one) && one.name.getText() === name,
    )?.initializer;
  const provide = property("provide");
  if (provide === undefined) return undefined;
  if (isFrom(types, calleeName(unwrapped(provide)), "@nestjs/core", APP_TOKENS) !== undefined) {
    return undefined;
  }
  const key = tokenKey(types, provide);
  if (key === undefined) return undefined;
  const scope = scopeIn(node);
  const target = property("useClass") ?? property("useExisting");
  if (target !== undefined) {
    const found = declaredAs(types, calleeName(unwrapped(target)));
    if (found.kind === "own" && ts.isClassDeclaration(found.node)) {
      return { key, target: { kind: "class", id: classId(found.node), name: found.name, scope } };
    }
  }
  if (scope.declared === "request")
    return { key, target: { kind: "request", written: oneLine(provide) } };
  const inject = property("inject");
  const injected = inject === undefined ? undefined : unwrapped(inject);
  if (
    injected !== undefined &&
    ts.isArrayLiteralExpression(injected) &&
    injected.elements.some((element) => isRequestToken(types, element))
  ) {
    return { key, target: { kind: "request", written: "REQUEST" } };
  }
  return { key, target: { kind: "static" } };
}
