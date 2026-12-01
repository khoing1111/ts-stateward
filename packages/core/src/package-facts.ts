/**
 * The `facts` line for a package function or property: the config's first, then the facts the
 * loaded plugins ship. Core reads the lines and knows no library. A line's key is a name as
 * written from a module (`"typeorm": { "Repository.find": … }`), which the type checker resolves
 * to a symbol; a declaration has the line whose key resolves to it (0041).
 */
import { createHash } from "node:crypto";
import ts from "typescript";
import { codeOnOneLine } from "./code-text.js";
import { packageVersionOf, unread, unreadFinding } from "./unread.js";
import type { Unread } from "./unread.js";
import type {
  FactKey,
  FactModule,
  FactNeed,
  FactSide,
  FactTarget,
  FileContext,
  FunctionFacts,
  PackageFactsConfig,
  TypeQueries,
  UnnamedFact,
  WithheldFacts,
} from "./types.js";

/** What a lookup asks of the program: how a key resolves. */
type FactTypes = Pick<TypeQueries, "factTarget" | "isOrExtends">;

/** What a lookup reads: the program's types, both sets of facts, and the file the code is in. */
export type FactContext = Pick<
  FileContext,
  "types" | "facts" | "shippedFacts" | "withheldFacts" | "sourceFile"
>;

/**
 * Which facts a lookup is after (`neverRejects`, `returns`): a line left out for the project's
 * version makes the lookup "not checked" only when it states one. Undefined: any line.
 */
export type FactWanted = keyof FunctionFacts;

/** The nodes each file context has reported a left-out facts line at, so each is said once. */
const reportedWithheld = new WeakMap<object, WeakSet<ts.Node>>();

/**
 * Reports, once per node, a lookup that found a facts line left out for the version the project
 * runs (`Unread` from `packageFactOf` and the lookups built on it): "not checked: <what>: <reason>",
 * with the line's hint. A rule then reads the call as it would with no line.
 */
export function reportWithheld(
  ctx: Pick<FileContext, "unknown">,
  found: Unread,
  node: ts.Node,
  what: string,
): void {
  let seen = reportedWithheld.get(ctx);
  if (seen === undefined) {
    seen = new WeakSet();
    reportedWithheld.set(ctx, seen);
  }
  if (seen.has(node)) return;
  seen.add(node);
  ctx.unknown({ ...unreadFinding(found, { what, hint: found.hint ?? "" }), node });
}

/** The `Unread` a line left out for the project's version gives: its reason and hint. */
function withheldUnread(left: WithheldFacts): Unread {
  return unread(left.reason, { hint: left.hint });
}

function states(fact: FunctionFacts, wanted: FactWanted | undefined): boolean {
  return wanted === undefined || fact[wanted] !== undefined;
}

/** The facts line a declaration has, the package it is listed under, and which set it is from. */
export type PackageFact = {
  readonly kind: "fact";
  readonly package: string;
  readonly fact: FunctionFacts;
  readonly source: "config" | "shipped";
};

function unwrapped(expression: ts.Expression): ts.Expression {
  let node = expression;
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node)
  ) {
    node = node.expression;
  }
  return node;
}

function declarationName(node: ts.Node): string | undefined {
  if (
    ts.isFunctionDeclaration(node) ||
    ts.isClassDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isMethodSignature(node) ||
    ts.isPropertyDeclaration(node) ||
    ts.isPropertySignature(node) ||
    ts.isVariableDeclaration(node) ||
    ts.isTypeAliasDeclaration(node)
  ) {
    return node.name !== undefined && ts.isIdentifier(node.name) ? node.name.text : undefined;
  }
  if (ts.isModuleDeclaration(node)) return ts.isIdentifier(node.name) ? node.name.text : undefined;
  return undefined;
}

/** The declaration's path in its package's types: `["Observable", "subscribe"]`. */
export function pathOf(node: ts.Node): string[] {
  const names: string[] = [];
  for (let at: ts.Node = node; !ts.isSourceFile(at); at = at.parent) {
    const name = declarationName(at);
    if (name !== undefined) names.unshift(name);
  }
  return names;
}

/** The name the call is made through: `onSnapshot` of `onSnapshot(…)`, `subscribe` of `a.subscribe(…)`. */
export function calleeName(call: ts.CallExpression | ts.NewExpression): ts.Identifier | undefined {
  const callee = unwrapped(call.expression);
  if (ts.isIdentifier(callee)) return callee;
  if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.name)) return callee.name;
  return undefined;
}

/**
 * `declared` with the value `name` is read on (`store` in `store.find`) as its receiver; as it is
 * for a bare name.
 */
export function withReceiverOf<T extends Declared>(declared: T, name: ts.Identifier): T {
  const parent = name.parent;
  return ts.isPropertyAccessExpression(parent) && parent.name === name
    ? { ...declared, receiver: parent.expression }
    : declared;
}

/**
 * The module a file imports a name from: `"firebase/firestore"` for `onSnapshot`, also through
 * `import name = require("…")`.
 */
export function importedFrom(sourceFile: ts.SourceFile, name: string): string | undefined {
  for (const statement of sourceFile.statements) {
    if (
      ts.isImportEqualsDeclaration(statement) &&
      statement.name.text === name &&
      ts.isExternalModuleReference(statement.moduleReference) &&
      ts.isStringLiteral(statement.moduleReference.expression)
    ) {
      return statement.moduleReference.expression.text;
    }
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
      continue;
    }
    const clause = statement.importClause;
    if (clause === undefined) continue;
    const bindings = clause.namedBindings;
    const named =
      clause.name?.text === name ||
      (bindings !== undefined &&
        (ts.isNamespaceImport(bindings)
          ? bindings.name.text === name
          : bindings.elements.some((element) => element.name.text === name)));
    if (named) return statement.moduleSpecifier.text;
  }
  return undefined;
}

/** The leftmost name of a callee: `db` of `db.users.watch`. */
export function rootName(expression: ts.Expression): string | undefined {
  const node = unwrapped(expression);
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    return rootName(node.expression);
  }
  if (ts.isCallExpression(node)) return rootName(node.expression);
  return undefined;
}

/** The name of the package a module path is in: `@acme/kit` of `@acme/kit/lib/x`. */
export function packageOfModule(module: string): string {
  const parts = module.split("/");
  return module.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] ?? module);
}

/**
 * The class a written `facts` line leaves for the developer to name (`throws: ["ErrorClass"]`): the
 * config warns of it until it is replaced.
 */
export const PLACEHOLDER_CLASS = "ErrorClass";

/** The kinds a `facts` line states of a call's errors, in the order a line writes them. */
const FACT_SIDES: readonly FactSide[] = ["throws", "rejects"];

/**
 * The kinds a `facts` line states for calls that need `sides`, once each, `throws` first. Kinds are
 * strict: `throws` states a synchronous throw, `rejects` a promise's rejection, so a line for a
 * class whose methods need both carries both.
 */
export function neededSides(sides: readonly FactSide[]): FactSide[] {
  return FACT_SIDES.filter((side) => sides.includes(side));
}

/** A key's name that stands for every name one step below: `"*"`, `"Repository.*"`. */
export const WILDCARD = "*";

/**
 * What a `facts` key names, by how it is written: one function or property (`"Repository.find"`),
 * every method and property of a class (`"Repository.*"`, `owner` is `"Repository"`), or every
 * function and method the module exports (`"*"`).
 */
export type FactGrain =
  | { readonly kind: "function" }
  | { readonly kind: "class"; readonly owner: string }
  | { readonly kind: "package" };

export function factGrainOf(name: string): FactGrain {
  if (name === WILDCARD) return { kind: "package" };
  const suffix = `.${WILDCARD}`;
  return name.endsWith(suffix) && name.length > suffix.length
    ? { kind: "class", owner: name.slice(0, -suffix.length) }
    : { kind: "function" };
}

/** The more specific grain wins: a function's line over its class's, a class's over its package's. */
const GRAIN_RANK: Readonly<Record<FactGrain["kind"], number>> = {
  function: 0,
  class: 1,
  package: 2,
};

/**
 * A package's declaration a lookup is for, with `receiver`, the value it is called or read on
 * (`store` in `store.find()`), when there is one: a class line states a method the class inherits
 * only through a receiver of the class.
 */
export type Declared = { readonly node: ts.Node; readonly receiver?: ts.Node };

/**
 * Whether a key's target states a call of `declaration` made through `receiver` (`store` in
 * `store.find()`; undefined when the call has none, or the caller does not know it): a declaration
 * it names on any call, or one a class inherits, called on a value of that class
 * (`FactTarget.throughReceiver`).
 */
function targetStates(
  types: FactTypes,
  target: FactTarget,
  declaration: ts.Node,
  receiver: ts.Node | undefined,
): boolean {
  if (target.kind !== "found") return false;
  if (target.declarations.has(declaration)) return true;
  const classes = target.throughReceiver.get(declaration);
  return classes !== undefined && receiver !== undefined && types.isOrExtends(receiver, classes);
}

/**
 * The line of `facts` whose key resolves to `declaration` (`TypeQueries.factTarget`): its module,
 * its name and the line. The most specific grain wins (`factGrainOf`): a function's line, then a
 * class's (`"Repository.*"`), then a package's (`"*"`); the line chosen replaces the coarser ones
 * whole. Among keys of one grain, the first the table lists. A class line states a method the
 * class inherits only through `receiver`, the value it is called on, when that is of the class.
 */
export function factLineOf(
  types: FactTypes,
  facts: PackageFactsConfig,
  declaration: ts.Node,
  receiver?: ts.Node,
): { package: string; name: string; fact: FunctionFacts } | undefined {
  let best: { package: string; name: string; fact: FunctionFacts; rank: number } | undefined;
  for (const [module, functions] of Object.entries(facts)) {
    for (const [name, fact] of Object.entries(functions)) {
      const rank = GRAIN_RANK[factGrainOf(name).kind];
      if (best !== undefined && best.rank <= rank) continue;
      if (targetStates(types, types.factTarget(module, name), declaration, receiver)) {
        if (rank === GRAIN_RANK.function) return { package: module, name, fact };
        best = { package: module, name, fact, rank };
      }
    }
  }
  return best === undefined
    ? undefined
    : { package: best.package, name: best.name, fact: best.fact };
}

/**
 * The facts line for a package's declaration from the config's `facts`. `Unread` when the
 * config's line is left out for the version the project runs (`"@versions"`) and states `wanted`;
 * undefined when no line names it.
 */
export function declarationFactOf(
  ctx: Pick<FileContext, "types" | "facts" | "withheldFacts">,
  declared: Declared,
  wanted?: FactWanted,
): PackageFact | Unread | undefined {
  const found = factLineOf(ctx.types, ctx.facts, declared.node, declared.receiver);
  if (found !== undefined) return { kind: "fact", ...found, source: "config" };
  const left = withheldFactOf(ctx.withheldFacts, ctx.types, declared, "config", wanted);
  return left === undefined ? undefined : withheldUnread(left);
}

/**
 * The facts left out for a file's project version (`FileContext.withheldFacts`) that would name a
 * declaration, as `factLineOf` finds a line, from `source` when given and stating `wanted` when
 * given: the call it names is then "not checked" with their reason. Undefined when none would.
 */
export function withheldFactOf(
  withheld: readonly WithheldFacts[],
  types: FactTypes,
  declared: Declared,
  source?: WithheldFacts["source"],
  wanted?: FactWanted,
): WithheldFacts | undefined {
  return withheld.find((left) => {
    if (source !== undefined && left.source !== source) return false;
    const table = { [left.package]: left.functions };
    const found = factLineOf(types, table, declared.node, declared.receiver);
    return found !== undefined && states(found.fact, wanted);
  });
}

/**
 * The facts line for `declared`, a declaration in a package's types: the config's line when one
 * resolves to it, else a shipped one. Undefined for a declaration of the project, or one no line
 * names.
 */
export function packageFactOf(
  declared: Declared & { readonly file: string },
  ctx: FactContext,
  wanted?: FactWanted,
): PackageFact | Unread | undefined {
  const { types } = ctx;
  if (types.isOwnFile(declared.file)) return undefined;
  const fromConfig = factLineOf(types, ctx.facts, declared.node, declared.receiver);
  if (fromConfig !== undefined) return { kind: "fact", ...fromConfig, source: "config" };
  // A line left out for the project's version: "not checked", never read as another version's.
  const left = (source: WithheldFacts["source"]): Unread | undefined => {
    const found = withheldFactOf(ctx.withheldFacts, types, declared, source, wanted);
    return found === undefined ? undefined : withheldUnread(found);
  };
  const ownLeft = left("config");
  if (ownLeft !== undefined) return ownLeft;
  const shipped = factLineOf(types, ctx.shippedFacts, declared.node, declared.receiver);
  return shipped === undefined ? left("shipped") : { kind: "fact", ...shipped, source: "shipped" };
}

/**
 * Why no `facts` key can name a call (`FactKey` `unnamed`): by the module the call is imported
 * from, when it is; else by the modules of its package.
 */
export function unnamedReason(found: Extract<FactModule, { kind: "unnamed" }>): string {
  return found.through === undefined
    ? "it is not imported, and no module of its package names it"
    : `no name from \`${found.through}\`, as the project imports it, reaches its declaration`;
}

/** Why a key found for a call is not given: read back, it names another declaration. */
export const UNRESOLVED_REASON = "the key that names it resolves to another declaration";

/** The version of each package a file's project runs, read once per file. */
const versionsRead = new WeakMap<ts.SourceFile, Map<string, string | undefined>>();

function versionFor(file: ts.SourceFile, packageName: string): string | undefined {
  let known = versionsRead.get(file);
  if (known === undefined) {
    known = new Map();
    versionsRead.set(file, known);
  }
  if (!known.has(packageName)) {
    const read = packageVersionOf({ file: file.fileName }, packageName);
    known.set(packageName, read.kind === "exact" ? read.version : undefined);
  }
  return known.get(packageName);
}

/** The code a reference is written as, on one line: `Words.parse`. */
function writtenText(reference: ts.Node): string {
  return codeOnOneLine(reference.getText());
}

/**
 * The `facts` key for `declared`, a function, property or class outside the project, as
 * `reference` (the callee of a call, a class named in a decorator) reaches it: the module the
 * project imports it from, as written, followed out of the project's own re-exports; for a global,
 * a module that exports it (`TypeQueries.factModuleOf`). The name is the one that resolves to it
 * in that module (`TypeQueries.factNameOf`), and the version the one `"@versions"` is checked
 * against: the installed version of the package that owns the module, left out for the
 * platform's modules and when it is not known. `unnamed` when no module names it. Every hint,
 * `Finding.needs`, quick fix and `coverage --facts` takes its key from here.
 *
 * Each key is read back with `TypeQueries.factTarget` before it is given: one that does not resolve
 * to `declared` would be a line that does nothing, so the call is `unnamed` instead.
 */
export function factKeyOf(
  types: Pick<TypeQueries, "factModuleOf" | "factTarget">,
  declared: { readonly node: ts.Node },
  reference: ts.Node,
): FactKey {
  const found = types.factModuleOf(declared.node, reference);
  if (found.kind === "unnamed") {
    return { kind: "unnamed", name: writtenText(reference), reason: unnamedReason(found) };
  }
  const back = types.factTarget(found.module, found.name);
  if (back.kind !== "found" || !back.declarations.has(declared.node)) {
    return { kind: "unnamed", name: writtenText(reference), reason: UNRESOLVED_REASON };
  }
  const version = found.platform
    ? undefined
    : versionFor(reference.getSourceFile(), packageOfModule(found.module));
  return {
    kind: "named",
    module: found.module,
    name: found.name,
    ...(version === undefined ? {} : { version }),
  };
}

function skippedParentheses(node: ts.Node): ts.Node {
  let at = node;
  while (ts.isParenthesizedExpression(at.parent)) at = at.parent;
  return at;
}

/**
 * What a `facts` line states of the function `reference` calls: `rejects` when the call's value is
 * a promise (a thenable, by its type), `throws` otherwise and for a constructor (`new X()`). A
 * function referenced without a call is read by what its declaration returns.
 */
export function factSideOf(
  types: Pick<TypeQueries, "isPromiseLike" | "returnsPromiseLike">,
  declared: { readonly node: ts.Node },
  reference: ts.Node,
): FactSide {
  const outer = skippedParentheses(reference);
  const parent = outer.parent;
  if (ts.isNewExpression(parent) && parent.expression === outer) return "throws";
  if (ts.isCallExpression(parent) && parent.expression === outer) {
    return types.isPromiseLike(parent) ? "rejects" : "throws";
  }
  const node = declared.node;
  return ts.isFunctionLike(node) && types.returnsPromiseLike(node) ? "rejects" : "throws";
}

/**
 * The `facts` line a call that no line states needs (`Finding.needs`): its key (`factKeyOf`) and
 * the side the function called states (`factSideOf`); `unnamed` when no key can name it.
 */
export function factNeedOf(
  types: Pick<TypeQueries, "factModuleOf" | "factTarget" | "isPromiseLike" | "returnsPromiseLike">,
  declared: { readonly node: ts.Node },
  reference: ts.Node,
): { kind: "named"; need: FactNeed } | { kind: "unnamed"; unnamed: UnnamedFact } {
  const key = factKeyOf(types, declared, reference);
  if (key.kind === "unnamed") {
    return { kind: "unnamed", unnamed: { name: key.name, reason: key.reason } };
  }
  const { module, name, version } = key;
  return {
    kind: "named",
    need: {
      module,
      name,
      ...(version === undefined ? {} : { version }),
      states: [factSideOf(types, declared, reference)],
    },
  };
}

/** A key as the config writes it: as an identifier where it is one, else quoted. */
export function factKeyText(key: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key);
}

/**
 * The config's `facts` line for a key, with `value` as the line's value (`{ throws: [] }`), as
 * a hint shows it: `facts: { "kit": { "@versions": "2.4.0", load: { throws: [] } } }`.
 */
export function factLineText(
  key: { readonly module: string; readonly name: string; readonly version?: string },
  value: string,
): string {
  const version =
    key.version === undefined
      ? ""
      : `${JSON.stringify("@versions")}: ${JSON.stringify(key.version)}, `;
  return `facts: { ${JSON.stringify(key.module)}: { ${version}${factKeyText(key.name)}: ${value} } }`;
}

/** How many `const` names are followed back to the promise they hold. */
const MAX_ALIASES = 4;

/**
 * The package function a name of the project stands for: `listen` in `const listen = onSnapshot`,
 * `const listen = db.onSnapshot` or `const { onSnapshot: listen } = firestore`. Only a name or a
 * property read is followed, never a call: `const stop = onSnapshot(…)` holds what the call
 * returned, not the function.
 */
export function packageFunctionOf(
  name: ts.Identifier,
  ctx: FactContext,
): { declared: Declared & { file: string }; through: ts.Expression | undefined } | undefined {
  const { types } = ctx;
  let current: ts.Expression = name;
  for (let depth = 0; depth <= MAX_ALIASES; depth++) {
    const node = unwrapped(current);
    const id = ts.isIdentifier(node)
      ? node
      : ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.name)
        ? node.name
        : undefined;
    if (id === undefined) return undefined;
    const symbol = types.symbolAt(id);
    const declared = symbol === undefined ? undefined : types.declarationOf(symbol);
    if (declared === undefined) return undefined;
    if (!types.isOwnFile(declared.file)) {
      const receiver = ts.isPropertyAccessExpression(node) ? node.expression : undefined;
      return {
        declared: receiver === undefined ? declared : { ...declared, receiver },
        through: receiver ?? node,
      };
    }
    const local = declared.node;
    if (ts.isBindingElement(local)) {
      const property = types.bindingPropertyOf(local);
      const source = property === undefined ? undefined : types.declarationOf(property);
      return source === undefined || types.isOwnFile(source.file)
        ? undefined
        : { declared: source, through: undefined };
    }
    if (
      !ts.isVariableDeclaration(local) ||
      (ts.getCombinedNodeFlags(local) & ts.NodeFlags.Const) === 0 ||
      local.initializer === undefined
    ) {
      return undefined;
    }
    current = local.initializer;
  }
  return undefined;
}

/**
 * The facts line for what a call calls (`useEffect(…)`, `db.watch(…)`): the package function
 * itself, or the one a name of the project stands for (`const watch = db.watch`). The config's
 * line first, then the ones the packs ship; undefined for the project's own functions and for one
 * no line names.
 */
export function callFactOf(
  call: ts.CallExpression | ts.NewExpression,
  ctx: FactContext,
  wanted?: FactWanted,
): PackageFact | Unread | undefined {
  const { types } = ctx;
  const name = calleeName(call);
  const symbol = name === undefined ? undefined : types.symbolAt(name);
  const declared = symbol === undefined ? undefined : types.declarationOf(symbol);
  if (declared === undefined) return undefined;
  if (types.isOwnFile(declared.file)) {
    const aliased = ts.isIdentifier(call.expression)
      ? packageFunctionOf(call.expression, ctx)
      : undefined;
    return aliased === undefined ? undefined : packageFactOf(aliased.declared, ctx, wanted);
  }
  return packageFactOf(name === undefined ? declared : withReceiverOf(declared, name), ctx, wanted);
}

/**
 * The package declaration an awaited expression comes from: the function of a call, the property
 * read (`api.cacheEntryRemoved`), or, for a name, the property it was destructured from
 * (`{ cacheEntryRemoved }` of a parameter) or the `const` it was given.
 */
function promiseSource(
  expression: ts.Expression,
  ctx: FactContext,
  depth: number,
): (Declared & { file: string }) | undefined {
  const { types } = ctx;
  const node = unwrapped(expression);
  const name = ts.isCallExpression(node)
    ? calleeName(node)
    : ts.isPropertyAccessExpression(node) || ts.isIdentifier(node)
      ? ts.isIdentifier(node)
        ? node
        : node.name
      : undefined;
  if (name === undefined || !ts.isIdentifier(name)) return undefined;
  const symbol = types.symbolAt(name);
  const declared = symbol === undefined ? undefined : types.declarationOf(symbol);
  if (declared === undefined) return undefined;
  if (!ts.isIdentifier(node) || !types.isOwnFile(declared.file)) {
    return withReceiverOf(declared, name);
  }
  const local = declared.node;
  if (ts.isBindingElement(local)) {
    const property = types.bindingPropertyOf(local);
    const source = property === undefined ? undefined : types.declarationOf(property);
    return source;
  }
  if (
    ts.isVariableDeclaration(local) &&
    (ts.getCombinedNodeFlags(local) & ts.NodeFlags.Const) !== 0 &&
    local.initializer !== undefined &&
    depth < MAX_ALIASES
  ) {
    return promiseSource(local.initializer, ctx, depth + 1);
  }
  return undefined;
}

/**
 * The facts line that says an awaited promise never rejects (`neverRejects: true`), when one
 * does: an `await` of it is then not a way out of the function. Undefined otherwise.
 */
export function neverRejectsFactOf(
  expression: ts.Expression,
  ctx: FactContext,
): PackageFact | Unread | undefined {
  const source = promiseSource(expression, ctx, 0);
  const found = source === undefined ? undefined : packageFactOf(source, ctx, "neverRejects");
  if (found?.kind === "unread") return found;
  return found?.fact.neverRejects === true ? found : undefined;
}

/**
 * The facts line that says a value comes from outside the program (`external: true`), when one
 * does: the result of a call of the package function (`redis.get(key)`), or a read of the
 * package property (`response.data`). Undefined otherwise.
 */
export function externalFactOf(
  expression: ts.Expression,
  ctx: FactContext,
): PackageFact | Unread | undefined {
  const node = unwrapped(expression);
  let found: PackageFact | Unread | undefined;
  if (ts.isCallExpression(node)) {
    found = callFactOf(node, ctx, "external");
  } else if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.name)) {
    const symbol = ctx.types.symbolAt(node.name);
    const declared = symbol === undefined ? undefined : ctx.types.declarationOf(symbol);
    found =
      declared === undefined
        ? undefined
        : packageFactOf({ ...declared, receiver: node.expression }, ctx, "external");
  }
  if (found?.kind === "unread") return found;
  return found?.fact.external === true ? found : undefined;
}

/** The edit distance between two texts, for the closest declared path. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      next.push(Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + cost));
    }
    row = next;
  }
  return row[b.length] ?? 0;
}

/**
 * The name closest to `name` of those a module has (`TypeQueries.factNames`): one that ends in the
 * same name first, else the nearest by spelling; undefined when none is near.
 */
function closestPath(name: string, paths: readonly string[]): string | undefined {
  const last = name.split(".").at(-1) ?? name;
  const same = paths.filter((one) => one === last || one.endsWith(`.${last}`));
  const pool = same.length > 0 ? same : paths;
  const limit = same.length > 0 ? Infinity : Math.max(2, Math.floor(name.length / 3));
  let best: { path: string; cost: number } | undefined;
  for (const one of pool) {
    const cost = distance(name, one);
    if (cost <= limit && (best === undefined || cost < best.cost)) best = { path: one, cost };
  }
  return best?.path;
}

/** The key closest to `name` that the module has, in the grain `name` is written in. */
function nearKey(name: string, paths: readonly string[]): string | undefined {
  const grain = factGrainOf(name);
  if (grain.kind !== "class") return closestPath(name, paths);
  const near = closestPath(grain.owner, paths);
  return near === undefined ? undefined : `${near}.${WILDCARD}`;
}

/** What one key of the config's `facts` resolves to in one program (`checkFactKeys`). */
export type FactKeyCheck = {
  readonly module: string;
  readonly name: string;
  readonly kind: FactTarget["kind"];
  /** With `no-name`: the closest name the module has, when one is near. */
  readonly near?: string;
  /**
   * With `found`: the kinds that can apply to the functions the key names
   * (`factSidesOfDeclaration`), each once; empty when it names none, such as a property or a type.
   */
  readonly fits?: readonly FactSide[];
};

/**
 * The kinds of a `facts` line that can apply to a declaration: `throws` for any function, method
 * or class (a function can throw before it returns, whatever its type says), and `rejects` too
 * unless every return its declaration states cannot be a promise (`mayReturnPromise`: a type
 * parameter, `any` or `unknown` can be one). Empty for anything else, whose kind the declaration
 * does not say. The kinds a hint, a quick fix or `coverage --facts` suggest for a call
 * (`factSideOf`) are always among them, so no line stateward suggests is warned of.
 */
export function factSidesOfDeclaration(
  types: Pick<TypeQueries, "mayReturnPromise">,
  node: ts.Node,
): readonly FactSide[] {
  if (ts.isClassDeclaration(node)) return ["throws"];
  if (!ts.isFunctionLike(node)) return [];
  return types.mayReturnPromise(node) ? ["throws", "rejects"] : ["throws"];
}

/** Each key of the config's `facts` resolved in one program, in the order the config lists them. */
export function checkFactKeys(
  facts: PackageFactsConfig,
  types: Pick<TypeQueries, "factTarget" | "factNames" | "mayReturnPromise">,
): FactKeyCheck[] {
  const checks: FactKeyCheck[] = [];
  for (const [module, functions] of Object.entries(facts)) {
    for (const name of Object.keys(functions)) {
      const target = types.factTarget(module, name);
      const { kind } = target;
      if (target.kind === "found") {
        const sides = [...target.declarations, ...target.throughReceiver.keys()].flatMap((node) =>
          factSidesOfDeclaration(types, node),
        );
        checks.push({ module, name, kind, fits: neededSides(sides) });
        continue;
      }
      const near = kind === "no-name" ? nearKey(name, types.factNames(module)) : undefined;
      checks.push({ module, name, kind, ...(near === undefined ? {} : { near }) });
    }
  }
  return checks;
}

/** A digest of the keys of `facts`: what `checkFactKeys` depends on. */
export function factKeysDigest(facts: PackageFactsConfig): string {
  const keys = Object.entries(facts).map(([module, functions]) => [module, Object.keys(functions)]);
  return createHash("sha1").update(JSON.stringify(keys)).digest("hex");
}

const KINDS: readonly FactTarget["kind"][] = ["found", "no-module", "no-name"];

/** `checkFactKeys`'s result as `JSON.stringify` wrote it; undefined for anything else. */
export function readFactKeyChecks(text: string): FactKeyCheck[] | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!Array.isArray(value)) return undefined;
  const items: readonly unknown[] = value;
  const checks: FactKeyCheck[] = [];
  for (const item of items) {
    if (typeof item !== "object" || item === null) return undefined;
    const module: unknown = Reflect.get(item, "module");
    const name: unknown = Reflect.get(item, "name");
    const kind = KINDS.find((one) => one === Reflect.get(item, "kind"));
    const near: unknown = Reflect.get(item, "near");
    const fits: unknown = Reflect.get(item, "fits");
    if (typeof module !== "string" || typeof name !== "string" || kind === undefined) {
      return undefined;
    }
    if (near !== undefined && typeof near !== "string") return undefined;
    // A key found carries the kinds that fit it; a check written before they were kept is read again.
    const sides = Array.isArray(fits)
      ? FACT_SIDES.filter((side) => fits.includes(side))
      : undefined;
    if ((kind === "found") !== (sides !== undefined)) return undefined;
    if (sides !== undefined && Array.isArray(fits) && sides.length !== fits.length)
      return undefined;
    checks.push({
      module,
      name,
      kind,
      ...(near === undefined ? {} : { near }),
      ...(sides === undefined ? {} : { fits: sides }),
    });
  }
  return checks;
}

/** `throws`, `rejects`, or both, as a warning names the kinds of a line. */
function kindsText(sides: readonly FactSide[]): string {
  return sides.map((side) => `\`${side}\``).join(" and ");
}

/**
 * The warning for a line whose kinds can apply to none of the functions its key names, in any
 * project (`FactKeyCheck.fits`): kinds are strict, so such a line settles nothing. Only a
 * `rejects` line can be one, when every declared signature returns a type that cannot be a
 * promise; `throws` always fits a function. Undefined when one of its kinds fits, or the key names
 * no function.
 */
function kindMisfit(
  checks: readonly FactKeyCheck[],
  facts: PackageFactsConfig,
): string | undefined {
  const [first] = checks;
  if (first === undefined) return undefined;
  const line = facts[first.module]?.[first.name];
  const stated = FACT_SIDES.filter((side) => line?.[side] !== undefined);
  const fits = neededSides(checks.flatMap((one) => one.fits ?? []));
  if (stated.length === 0 || fits.length === 0 || stated.some((side) => fits.includes(side))) {
    return undefined;
  }
  return `\`${first.module}\`'s \`${first.name}\` returns no promise, so the line's ${kindsText(stated)} settles nothing: state what it throws in \`throws\``;
}

/** The config's facts lines checked against the program's types (`unmatchedFacts`). */
export type FactsMatch = {
  /**
   * A line whose name resolves to nothing in its module, with the closest name when one is near;
   * and a line whose `throws` or `rejects` fits none of the functions it names, with the kind that
   * does.
   */
  readonly unmatched: readonly string[];
  /** A line whose module no project's types load (not installed, or not imported). */
  readonly notChecked: readonly string[];
};

/**
 * Each line of the config's `facts`, as the projects resolve it (`checkFactKeys`, one list per
 * project): a line one project resolves is matched; else a warning for a name its module does
 * not have, with the closest name it has ("`ioredis` has no function `Redis.hget`; did you mean
 * `RedisCommander.hget`?"), and "not checked" for a module no project's types load.
 */
export function unmatchedFacts(
  projects: readonly (readonly FactKeyCheck[])[],
  facts: PackageFactsConfig = {},
): FactsMatch {
  const byKey = new Map<string, FactKeyCheck[]>();
  for (const checks of projects) {
    for (const check of checks) {
      const key = `${check.module}\u0000${check.name}`;
      byKey.set(key, [...(byKey.get(key) ?? []), check]);
    }
  }
  const unmatched: string[] = [];
  const notChecked: string[] = [];
  for (const checks of byKey.values()) {
    if (checks.some((one) => one.kind === "found")) {
      const misfit = kindMisfit(checks, facts);
      if (misfit !== undefined) unmatched.push(misfit);
      continue;
    }
    const missing = checks.find((one) => one.kind === "no-name");
    const [first] = checks;
    if (missing !== undefined) {
      const why = missing.near === undefined ? "" : `; did you mean \`${missing.near}\`?`;
      const grain = factGrainOf(missing.name);
      const what =
        grain.kind === "class" ? `class \`${grain.owner}\`` : `function \`${missing.name}\``;
      unmatched.push(`\`${missing.module}\` has no ${what}${why}`);
    } else if (first !== undefined) {
      notChecked.push(
        `not checked: whether \`${first.module}\` declares \`${first.name}\`: the project's types do not load \`${first.module}\``,
      );
    }
  }
  return { unmatched, notChecked };
}
