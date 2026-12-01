// Reads what `nestjs/error-becomes-500` needs beyond the route model: each route handler's
// declaration id (how the errors pack's `errors/throws` names it), the places in it that throw or
// call a function of the project, and the exception filters of each route's lifecycle.
import ts from "@stateward/core/typescript";
import { classIdOf, declarationFactOf, factKeyOf, factLineText } from "@stateward/core";
import {
  ERROR_STATUS_FIELD,
  HTTP_ERRORS,
  ROUTE_DECORATORS,
  RXJS_OPERATORS_STATED,
  statedFor,
  versioned,
} from "./facts.js";
import type { ErrorStatusRule } from "./facts.js";
import type { FileContext, Location, TypeQueries, Unread as NotRead } from "@stateward/core";
import type { GuardFacts } from "./read-guards.js";
import {
  calleeName,
  classChainOf,
  constValue,
  declaredAs,
  decoratorCall,
  importsNest,
  isFrom,
  locationOf,
  oneLine,
  originOf,
  rxjsEffect,
  unwrapped,
} from "./nest.js";
import type { Origin } from "./nest.js";
import { readFile } from "./read.js";
import type { FileModel, Unread } from "./model.js";

/**
 * An exception filter as a route's lifecycle registers it. `catches` lists the error classes of
 * its `@Catch(…)`, by the ids `errors/throws` gives classes; an empty list catches every error
 * (`@Catch()`, or no `@Catch` at all, as Nest reads it).
 */
export type FilterRead =
  | { kind: "catches"; name: string; classes: string[] }
  /** A filter whose class or `@Catch` arguments the pack does not read: why, as a short phrase. */
  | { kind: "unread"; written: string; reason: string; location: Location; hint?: string }
  /**
   * An interceptor of the project that calls rxjs's `catchError`: it may turn the error into a
   * response or another error, so what the route answers is not known.
   */
  | { kind: "maps"; name: string; location: Location };

/** A place in a handler that can throw: a call of a function of the project, or a `throw`. */
export type ThrowPlace =
  /** `id` is the called function's declaration id; `text` the call as a message names it. */
  | { kind: "call"; id: string; text: string; location: Location }
  /**
   * `throw new X(…)`: `id` is the class id. `status`: for `new HttpException(…, status)`, the
   * status when it is one number literal, else null; left out for any other class.
   */
  | { kind: "throw"; id: string; location: Location; status?: number | null };

/** A route handler, by where its name is (`RouteModel.location.start`). */
export type HandlerRead = {
  at: number;
  /** The method's declaration id, as `errors/throws` keys functions; null when it has none. */
  id: string | null;
  filters: FilterRead[];
  places: ThrowPlace[];
};

/** One file's summary for the rule: the route model, and the filters and handlers read. */
export type ErrorRoutesFile = {
  model: FileModel | null;
  /** `app.useGlobalFilters(…)` and `APP_FILTER` providers in the file. */
  globalFilters: FilterRead[];
  /** The filters of each controller with routes (with its base classes'), by where its name is. */
  controllers: { at: number; filters: FilterRead[] }[];
  handlers: HandlerRead[];
  /** Routes the rule does not read: a route a controller inherits, an `@Sse` route. */
  unread: Unread[];
  /** Which errors NestJS's default filter gives a status in this file's project, by its version. */
  errorStatus: ErrorStatus;
  /** Whether it gives an `http-errors` error its status, by the same version. */
  httpErrors: HttpErrorsStatus;
};

/** `HTTP_ERRORS` for a file's project, or why its NestJS version does not say. */
export type HttpErrorsStatus =
  { kind: "known"; value: boolean } | { kind: "unread"; reason: string; hint: string };

/** `ERROR_STATUS_FIELD` for a file's project, or why its NestJS version does not say. */
export type ErrorStatus =
  { kind: "known"; value: ErrorStatusRule } | { kind: "unread"; reason: string; hint: string };

const CATCH: ReadonlySet<string> = new Set(["Catch"]);
const USE_FILTERS: ReadonlySet<string> = new Set(["UseFilters"]);
const APPLY_DECORATORS: ReadonlySet<string> = new Set(["applyDecorators"]);
const CONTROLLER: ReadonlySet<string> = new Set(["Controller"]);
const APP_FILTER: ReadonlySet<string> = new Set(["APP_FILTER"]);
const APP_INTERCEPTOR: ReadonlySet<string> = new Set(["APP_INTERCEPTOR"]);
const USE_INTERCEPTORS: ReadonlySet<string> = new Set(["UseInterceptors"]);
const SSE: ReadonlySet<string> = new Set(["Sse"]);
const BASE_EXCEPTION_FILTER: ReadonlySet<string> = new Set(["BaseExceptionFilter"]);
const ROUTE_NAMES: ReadonlySet<string> = new Set(Object.keys(ROUTE_DECORATORS));

/** How deep project decorators and base classes are followed. */
const MAX_DEPTH = 4;
/** The places kept per handler: enough to name where an error comes from, bounded. */
const MAX_PLACES = 100;

// ---- class ids, as `errors/throws` gives them ---------------------------------------------------

/** `X` in `X`, `ns.X`, `new X(…)`. */
function classNameNode(node: ts.Expression): ts.Node {
  const bare = unwrapped(node);
  return ts.isPropertyAccessExpression(bare) ? bare.name : bare;
}

// ---- filters the config states (`facts`) ---------------------------------------------------------

/** The platform's error classes: a bare name of one in `catches` is the platform's, as `errors/throws` names it. */
const PLATFORM_ERRORS: ReadonlySet<string> = new Set([
  "Error",
  "TypeError",
  "RangeError",
  "SyntaxError",
  "URIError",
  "ReferenceError",
  "EvalError",
  "AggregateError",
  "DOMException",
]);

/** A class of a `catches` fact as `errors/throws` names it: an id as written, else a name of the package or the platform. */
function caughtId(packageName: string, written: string): string {
  if (written.startsWith("package:") || written.startsWith("builtin:")) return written;
  return PLATFORM_ERRORS.has(written) ? `builtin:${written}` : `package:${packageName}#${written}`;
}

/**
 * What the config says a package's filter class catches (`facts[pkg][Class].catches`): the class
 * ids, sorted; none for `["*"]`, which catches every error. Undefined when it says nothing.
 */
function statedFilter(
  facts: GuardFacts,
  types: TypeQueries,
  origin: { package: string; name: string; declaration: ts.Node },
): string[] | NotRead | undefined {
  const found = declarationFactOf(
    { facts: facts.facts, withheldFacts: facts.withheldFacts, types },
    { node: origin.declaration },
    "catches",
  );
  if (found?.kind === "unread") return found;
  const catches = found?.fact.catches;
  if (catches === undefined) return undefined;
  if (catches.includes("*")) return [];
  return [...new Set(catches.map((one) => caughtId(origin.package, one)))].sort();
}

/**
 * The hint for a package's filter: the `facts` line that states what it catches, keyed as the
 * file reaches the class (`reference`).
 */
function catchesHint(
  types: TypeQueries,
  origin: Extract<Origin, { kind: "package" }>,
  reference: ts.Node,
): string {
  const key = factKeyOf(types, { node: origin.declaration }, reference);
  if (key.kind === "unnamed") {
    return `\`${key.name}\` cannot be named in \`facts\` (${key.reason}): register a filter of the project that catches the errors`;
  }
  return `state what it catches in the config: \`${factLineText(key, '{ catches: ["ErrorClass"] }')}\` (\`["*"]\` when it catches every error)`;
}

// ---- exception filters ---------------------------------------------------------------------------

/**
 * What a filter class of the project catches: its `@Catch(…)` classes, or those of the class it
 * extends (Nest reads the metadata through the prototype chain); none written catches all.
 */
function filterClass(
  types: TypeQueries,
  node: ts.ClassDeclaration,
  written: string,
  at: ts.Node,
  facts: GuardFacts,
): FilterRead {
  const name = node.name?.text ?? written;
  for (const decorator of ts.getDecorators(node) ?? []) {
    const call = decoratorCall(decorator);
    if (
      isFrom(
        types,
        calleeName(call?.expression ?? decorator.expression),
        "@nestjs/common",
        CATCH,
      ) === undefined
    ) {
      continue;
    }
    const classes: string[] = [];
    for (const argument of call?.arguments ?? []) {
      const id = classIdOf(types, classNameNode(argument));
      if (id === undefined) {
        return {
          kind: "unread",
          written,
          reason: `\`${oneLine(argument)}\` in its \`@Catch\` is not a class stateward can name`,
          location: locationOf(argument),
        };
      }
      classes.push(id);
    }
    return { kind: "catches", name, classes: [...new Set(classes)].sort() };
  }
  const chain = classChainOf(types, node);
  if (chain.kind === "unread") {
    return { kind: "unread", written, reason: chain.reason, location: locationOf(at) };
  }
  const [, parent] = chain.value.classes;
  if (parent !== undefined) {
    const inherited = filterClass(types, parent, written, at, facts);
    return inherited.kind === "catches" ? { ...inherited, name } : inherited;
  }
  const { base } = chain.value;
  if (base === undefined) return { kind: "catches", name, classes: [] };
  const origin = originOf(types, classNameNode(base));
  if (origin.kind === "package" && origin.package === "@nestjs/core") {
    return { kind: "catches", name, classes: [] };
  }
  if (origin.kind === "package") {
    const stated = statedFilter(facts, types, origin);
    if (stated !== undefined && !Array.isArray(stated)) {
      return {
        kind: "unread",
        written,
        reason: stated.reason,
        location: locationOf(at),
        ...(stated.hint === undefined ? {} : { hint: stated.hint }),
      };
    }
    if (stated !== undefined) return { kind: "catches", name, classes: stated };
  }
  return {
    kind: "unread",
    written,
    reason: `\`${name}\` extends \`${oneLine(base)}\`, whose \`@Catch\` is not read`,
    location: locationOf(at),
    ...(origin.kind === "package" ? { hint: catchesHint(types, origin, classNameNode(base)) } : {}),
  };
}

/**
 * A filter as `@UseFilters(…)`, `useGlobalFilters(…)` or an `APP_FILTER` provider names it, or
 * undefined for Nest's own `BaseExceptionFilter`, which is what runs without a filter.
 */
function filterOf(
  types: TypeQueries,
  argument: ts.Expression,
  facts: GuardFacts,
): FilterRead | undefined {
  const written = oneLine(argument);
  let bare = unwrapped(argument);
  const held = ts.isIdentifier(bare) ? constValue(types, bare) : undefined;
  if (held !== undefined && ts.isNewExpression(held)) bare = held;
  if (ts.isNewExpression(bare)) bare = unwrapped(bare.expression);
  if (!ts.isIdentifier(bare) && !ts.isPropertyAccessExpression(bare)) {
    return {
      kind: "unread",
      written,
      reason: `the filter \`${written}\` is not a class or \`new\` of one`,
      location: locationOf(argument),
    };
  }
  const origin = originOf(types, calleeName(bare));
  switch (origin.kind) {
    case "own":
      return ts.isClassDeclaration(origin.node)
        ? filterClass(types, origin.node, written, argument, facts)
        : {
            kind: "unread",
            written,
            reason: `the filter \`${written}\` is not a class or \`new\` of one`,
            location: locationOf(argument),
          };
    case "package":
      if (isFrom(types, calleeName(bare), "@nestjs/core", BASE_EXCEPTION_FILTER) !== undefined) {
        return undefined;
      }
      {
        const stated = statedFilter(facts, types, origin);
        if (stated !== undefined && !Array.isArray(stated)) {
          return {
            kind: "unread",
            written,
            reason: stated.reason,
            location: locationOf(argument),
            ...(stated.hint === undefined ? {} : { hint: stated.hint }),
          };
        }
        if (stated !== undefined) return { kind: "catches", name: origin.name, classes: stated };
      }
      return {
        kind: "unread",
        written,
        reason: `the filter \`${origin.name}\` comes from \`${origin.package}\`, whose \`@Catch\` is not read`,
        location: locationOf(argument),
        hint: catchesHint(types, origin, bare),
      };
    case "unknown":
      return {
        kind: "unread",
        written,
        reason: `the filter \`${written}\` does not resolve to a class`,
        location: locationOf(argument),
      };
    default: {
      const unreachable: never = origin;
      return unreachable;
    }
  }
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

/** The filters a decorator expression adds: `@UseFilters`, through `applyDecorators` and project decorators. */
function decoratorFilters(
  types: TypeQueries,
  expression: ts.Expression,
  depth: number,
  facts: GuardFacts,
): FilterRead[] {
  const call = ts.isCallExpression(expression) ? expression : undefined;
  const callee = calleeName(call?.expression ?? expression);
  if (isFrom(types, callee, "@nestjs/common", USE_FILTERS) !== undefined) {
    return (call?.arguments ?? []).flatMap((one) => filterOf(types, one, facts) ?? []);
  }
  if (isFrom(types, callee, "@nestjs/common", USE_INTERCEPTORS) !== undefined) {
    return (call?.arguments ?? []).flatMap((one) => interceptorOf(types, one) ?? []);
  }
  if (isFrom(types, callee, "@nestjs/common", APPLY_DECORATORS) !== undefined) {
    return (call?.arguments ?? []).flatMap((one) =>
      decoratorFilters(types, unwrapped(one), depth + 1, facts),
    );
  }
  const found = declaredAs(types, callee);
  if (found.kind !== "own") return [];
  if (depth > MAX_DEPTH) {
    // A project decorator past the limit may add a filter: the route's filters are not read.
    return [
      {
        kind: "unread",
        written: oneLine(expression),
        reason: `stateward follows decorators up to ${String(MAX_DEPTH)} levels`,
        location: locationOf(expression),
      },
    ];
  }
  const fn = functionOf(found.node);
  if (fn?.body === undefined) return [];
  const filters: FilterRead[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const inner = decoratorFilters(types, node, depth + 1, facts);
      if (inner.length > 0) {
        filters.push(...inner);
        return;
      }
    }
    if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit);
  };
  visit(fn.body);
  return filters;
}

function decoratedFilters(
  types: TypeQueries,
  node: ts.HasDecorators,
  facts: GuardFacts,
): FilterRead[] {
  return (ts.getDecorators(node) ?? []).flatMap((decorator) =>
    decoratorFilters(types, decorator.expression, 0, facts),
  );
}

/** A controller's filters, with those of its project base classes. */
function classFilters(
  types: TypeQueries,
  node: ts.ClassDeclaration,
  facts: GuardFacts,
): FilterRead[] {
  const chain = classChainOf(types, node);
  if (chain.kind === "unread") {
    return [
      ...decoratedFilters(types, node, facts),
      {
        kind: "unread",
        written: node.name?.text ?? "the controller",
        reason: chain.reason,
        location: locationOf(node.name ?? node),
      },
    ];
  }
  return [...chain.value.classes].reverse().flatMap((one) => decoratedFilters(types, one, facts));
}

/** `{ provide: APP_FILTER, useClass: X }`: the filter; undefined for any other object. */
function appFilterOf(
  types: TypeQueries,
  node: ts.ObjectLiteralExpression,
  facts: GuardFacts,
): FilterRead[] {
  const property = (name: string): ts.PropertyAssignment | undefined =>
    node.properties.find(
      (one): one is ts.PropertyAssignment =>
        ts.isPropertyAssignment(one) && ts.isIdentifier(one.name) && one.name.text === name,
    );
  const provide = property("provide");
  if (provide === undefined) return [];
  const token = calleeName(unwrapped(provide.initializer));
  const value = property("useClass") ?? property("useValue") ?? property("useExisting");
  if (isFrom(types, token, "@nestjs/core", APP_INTERCEPTOR) !== undefined) {
    const interceptor = value === undefined ? undefined : interceptorOf(types, value.initializer);
    return interceptor === undefined ? [] : [interceptor];
  }
  if (isFrom(types, token, "@nestjs/core", APP_FILTER) === undefined) return [];
  if (value === undefined) {
    return [
      {
        kind: "unread",
        written: oneLine(node),
        reason: "an `APP_FILTER` provider gives its filter with neither `useClass` nor `useValue`",
        location: locationOf(node),
      },
    ];
  }
  const filter = filterOf(types, value.initializer, facts);
  return filter === undefined ? [] : [filter];
}

/** `app.useGlobalFilters(…)` and `app.useGlobalInterceptors(…)`: what they register. */
function globalFiltersOf(
  types: TypeQueries,
  call: ts.CallExpression,
  facts: GuardFacts,
): FilterRead[] {
  const callee = call.expression;
  if (!ts.isPropertyAccessExpression(callee)) return [];
  const method = callee.name.text;
  if (method !== "useGlobalFilters" && method !== "useGlobalInterceptors") return [];
  // Nest's method; a method of the project with the same name is not it.
  if (declaredAs(types, callee.name).kind === "own") return [];
  return call.arguments.flatMap(
    (one) =>
      (method === "useGlobalFilters" ? filterOf(types, one, facts) : interceptorOf(types, one)) ??
      [],
  );
}

// ---- interceptors --------------------------------------------------------------------------------

/**
 * Whether a class of the project, or a project class it extends, calls an rxjs operator the NestJS
 * docs say maps errors (`catchError`, `RXJS_OPERATORS`); why
 * not known when its base classes are followed past the limit.
 */
function callsCatchError(
  types: TypeQueries,
  node: ts.ClassDeclaration,
): boolean | { kind: "unread"; reason: string } {
  const calls = (inner: ts.Node): boolean => {
    if (
      ts.isIdentifier(inner) &&
      ts.isCallExpression(inner.parent) &&
      rxjsEffect(types, inner) === "maps-errors"
    ) {
      return true;
    }
    return ts.forEachChild(inner, calls) ?? false;
  };
  const chain = classChainOf(types, node);
  if (chain.kind === "unread") return chain;
  if (!chain.value.classes.some((one) => ts.forEachChild(one, calls) === true)) return false;
  const stated = statedFor(RXJS_OPERATORS_STATED, node.getSourceFile().fileName);
  return stated.kind === "known" ? true : { kind: "unread", reason: stated.reason };
}

/** An interceptor that may map errors (`FilterRead` "maps"), or undefined for any other. */
function interceptorOf(types: TypeQueries, argument: ts.Expression): FilterRead | undefined {
  let bare = unwrapped(argument);
  const held = ts.isIdentifier(bare) ? constValue(types, bare) : undefined;
  if (held !== undefined && ts.isNewExpression(held)) bare = held;
  if (ts.isNewExpression(bare)) bare = unwrapped(bare.expression);
  if (!ts.isIdentifier(bare) && !ts.isPropertyAccessExpression(bare)) return undefined;
  const origin = originOf(types, calleeName(bare));
  if (origin.kind !== "own" || !ts.isClassDeclaration(origin.node)) return undefined;
  const maps = callsCatchError(types, origin.node);
  if (typeof maps === "object") {
    return {
      kind: "unread",
      written: origin.name,
      reason: maps.reason,
      location: locationOf(argument),
    };
  }
  return maps ? { kind: "maps", name: origin.name, location: locationOf(argument) } : undefined;
}

// ---- handlers ------------------------------------------------------------------------------------

/** `paymentsService.charge()` for `this.paymentsService.charge(dto)`. */
function callText(call: ts.CallExpression): string {
  const text = oneLine(call.expression).replace(/^this\./, "");
  return `${text}()`;
}

const HTTP_EXCEPTION_ID = "package:@nestjs/common#HttpException";

/** The status of `new HttpException(response, status)`: one number, else null. */
function statusOf(types: TypeQueries, created: ts.NewExpression): number | null {
  const second = created.arguments?.[1];
  const found = second === undefined ? "not-finite" : types.literalsOf(second);
  const [only] = found === "not-finite" ? [] : found;
  return only !== undefined && found.length === 1 && typeof only.value === "number"
    ? only.value
    : null;
}

function placesOf(types: TypeQueries, method: ts.MethodDeclaration): ThrowPlace[] {
  const places: ThrowPlace[] = [];
  const visit = (node: ts.Node): void => {
    if (places.length >= MAX_PLACES) return;
    if (ts.isCallExpression(node)) {
      const symbol = types.symbolAt(calleeName(node.expression));
      const declaration = symbol === undefined ? undefined : types.declarationOf(symbol);
      if (symbol !== undefined && declaration !== undefined && types.isOwnFile(declaration.file)) {
        places.push({
          kind: "call",
          id: symbol.id,
          text: callText(node),
          location: locationOf(node),
        });
      }
    }
    if (ts.isThrowStatement(node)) {
      const thrown = unwrapped(node.expression);
      const id = ts.isNewExpression(thrown)
        ? classIdOf(types, classNameNode(thrown.expression))
        : undefined;
      if (id !== undefined && ts.isNewExpression(thrown)) {
        const status = id === HTTP_EXCEPTION_ID ? { status: statusOf(types, thrown) } : {};
        places.push({ kind: "throw", id, location: locationOf(node), ...status });
      }
    }
    ts.forEachChild(node, visit);
  };
  if (method.body !== undefined) visit(method.body);
  return places;
}

function hasDecorator(
  types: TypeQueries,
  method: ts.MethodDeclaration,
  names: ReadonlySet<string>,
): boolean {
  return (ts.getDecorators(method) ?? []).some((decorator) => {
    const call = decoratorCall(decorator);
    return (
      isFrom(
        types,
        calleeName(call?.expression ?? decorator.expression),
        "@nestjs/common",
        names,
      ) !== undefined
    );
  });
}

/**
 * The routes of a controller the rule does not read, each as a place not checked: an `@Sse`
 * route, and a route declared in a project class the controller extends.
 */
function unreadRoutes(types: TypeQueries, node: ts.ClassDeclaration, name: string): Unread[] {
  const unread: Unread[] = [];
  for (const member of node.members) {
    if (ts.isMethodDeclaration(member) && hasDecorator(types, member, SSE)) {
      unread.push({
        message: `not checked: whether the \`@Sse\` route \`${member.name.getText()}()\` of \`${name}\` answers 500: errors of an event stream are not read`,
        hint: "handle the stream's errors in the observable, for example with `catchError`",
        location: locationOf(member.name),
      });
    }
  }
  const own = new Set(
    node.members.flatMap((member) => (member.name === undefined ? [] : [member.name.getText()])),
  );
  const chain = classChainOf(types, node);
  if (chain.kind === "unread") {
    unread.push({
      message: `not checked: whether the routes \`${name}\` inherits answer 500: ${chain.reason}`,
      hint: chain.hint ?? "declare the routes in the controller itself",
      location: locationOf(node.name ?? node),
    });
    return unread;
  }
  for (const at of chain.value.classes.slice(1)) {
    const origin = { name: at.name?.text ?? "the base class" };
    for (const member of at.members) {
      if (!ts.isMethodDeclaration(member) || own.has(member.name.getText())) continue;
      if (!hasDecorator(types, member, ROUTE_NAMES) && !hasDecorator(types, member, SSE)) continue;
      own.add(member.name.getText());
      unread.push({
        message: `not checked: whether the route \`${member.name.getText()}()\` of \`${name}\` answers 500: it is declared in the base class \`${origin.name}\``,
        hint: `declare the route in \`${name}\`, calling the base class's method`,
        location: locationOf(member.name),
      });
    }
  }
  return unread;
}

function isController(types: TypeQueries, node: ts.ClassDeclaration): boolean {
  return (ts.getDecorators(node) ?? []).some((decorator) => {
    const call = decoratorCall(decorator);
    return (
      isFrom(
        types,
        calleeName(call?.expression ?? decorator.expression),
        "@nestjs/common",
        CONTROLLER,
      ) !== undefined
    );
  });
}

function errorStatusOf(file: string): ErrorStatus {
  const read = versioned(ERROR_STATUS_FIELD, file);
  return read.kind === "known"
    ? read
    : { kind: "unread", reason: read.reason, hint: read.hint ?? "install `@nestjs/core`" };
}

function httpErrorsOf(file: string): HttpErrorsStatus {
  const read = versioned(HTTP_ERRORS, file);
  return read.kind === "known"
    ? read
    : { kind: "unread", reason: read.reason, hint: read.hint ?? "install `@nestjs/core`" };
}

/** One file's summary for `nestjs/error-becomes-500`; undefined when it has nothing the rule reads. */
export function readErrorRoutes(ctx: FileContext): ErrorRoutesFile | undefined {
  if (!importsNest(ctx.types, ctx.sourceFile)) return undefined;
  const model = readFile(ctx) ?? null;
  const { types } = ctx;
  const file: ErrorRoutesFile = {
    model,
    globalFilters: [],
    controllers: [],
    handlers: [],
    unread: [],
    errorStatus: errorStatusOf(ctx.file),
    httpErrors: httpErrorsOf(ctx.file),
  };
  const visit = (node: ts.Node): void => {
    if (ts.isClassDeclaration(node) && node.name !== undefined && isController(types, node)) {
      const routes = node.members.filter(
        (member): member is ts.MethodDeclaration =>
          ts.isMethodDeclaration(member) && hasDecorator(types, member, ROUTE_NAMES),
      );
      if (routes.length > 0) {
        file.controllers.push({
          at: node.name.getStart(),
          filters: classFilters(types, node, ctx),
        });
      }
      file.unread.push(...unreadRoutes(types, node, node.name.text));
      for (const method of routes) {
        file.handlers.push({
          at: method.name.getStart(),
          id: types.symbolAt(method.name)?.id ?? null,
          filters: decoratedFilters(types, method, ctx),
          places: placesOf(types, method),
        });
      }
    }
    if (ts.isCallExpression(node)) file.globalFilters.push(...globalFiltersOf(types, node, ctx));
    if (ts.isObjectLiteralExpression(node))
      file.globalFilters.push(...appFilterOf(types, node, ctx));
    ts.forEachChild(node, visit);
  };
  visit(ctx.sourceFile);
  const empty =
    model === null &&
    file.globalFilters.length +
      file.controllers.length +
      file.handlers.length +
      file.unread.length ===
      0;
  return empty ? undefined : file;
}
