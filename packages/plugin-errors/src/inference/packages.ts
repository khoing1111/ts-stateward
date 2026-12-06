import ts from "@stateward/core/typescript";
import {
  WILDCARD,
  factKeyOf,
  factLineOf,
  factSideOf,
  packageVersionOf,
  pathOf,
} from "@stateward/core";
import type {
  FileContext,
  FunctionFacts,
  PackageFactsConfig,
  TypeQueries,
  WithheldFacts,
} from "@stateward/core";
import { BUILTIN_ERRORS, builtinId, isBuiltin } from "./builtins.js";
import { packageClassId } from "./summarize.js";
import type { PackageCall, PackageResolver, QuietCall } from "./summarize.js";
import { UNKNOWN_REASONS } from "./summary.js";
import type { UnknownReason } from "./summary.js";
import type { ClassFact, PackageFacts, Side } from "./summary.js";

/**
 * Library facts for the Errors pack: what a call into a package throws, from its contract only
 * (0041), from the first source that answers:
 *
 * 1. the project's config (`facts`);
 * 2. the facts the loaded packs ship (`Plugin.facts`);
 * 3. else unknown: "its errors are not stated", with a hint that gives the `facts` line.
 *
 * A line names the call when its key resolves to the called declaration (`factLineOf`). The
 * package's code and the doc comments of its declarations are never read.
 */

export { UNKNOWN_REASONS };
export type { UnknownReason };

const NOTHING: Side = { classes: [], unknown: [] };

/** The reason a call into a package with no line, or none of the kind it needs, is unknown. */
const NOT_STATED: UnknownReason = "its errors are not stated";

/** The reason a promise is unknown when its call's line states `throws` and no `rejects`. */
const REJECTS_NOT_STATED: UnknownReason =
  "its `facts` line states no `rejects`, the kind its promise needs";

type Sides = { readonly throws: Side; readonly rejects: Side };

/** A class a fact names: a built-in error, or the package's own class. */
function classIdOf(packageName: string, name: string): string {
  return BUILTIN_ERRORS.has(name) ? builtinId(name) : packageClassId(packageName, name);
}

function side(classes: readonly string[], unknown: readonly string[] = []): Side {
  return { classes: [...new Set(classes)].sort(), unknown: [...new Set(unknown)].sort() };
}

/**
 * What a line says of a call. Kinds are strict: `throws` is what the call throws synchronously,
 * `rejects` what the promise it returns rejects with. The kind the call needs (`rejects` for a
 * call whose value is a promise, `throws` otherwise) is not stated when the line leaves it out,
 * so a line of the other kind never settles the call. A call that returns no promise rejects with
 * nothing.
 */
function configured(entry: FunctionFacts, packageName: string, promise: boolean): Sides {
  const named = (list: readonly string[] | undefined): Side =>
    list === undefined
      ? side([], [NOT_STATED])
      : side(list.map((name) => classIdOf(packageName, name)));
  if (!promise) return { throws: named(entry.throws), rejects: NOTHING };
  const rejects =
    entry.rejects === undefined && entry.throws !== undefined
      ? side([], [REJECTS_NOT_STATED])
      : named(entry.rejects);
  return { throws: side(named(entry.throws ?? []).classes), rejects };
}

/**
 * The error classes a table states a parent of (`extends`), from `named` up through their parents
 * in the same table, so a reader can follow them: the config's line for a class wins. A class
 * without such a line is left out, so it stays open.
 */
function statedClasses(
  own: Readonly<Record<string, FunctionFacts>> | undefined,
  shipped: Readonly<Record<string, FunctionFacts>> | undefined,
  packageName: string,
  named: readonly string[],
): ClassFact[] {
  const lineOf = (name: string): string | undefined =>
    own?.[name]?.extends ?? (own?.[name] === undefined ? shipped?.[name]?.extends : undefined);
  const found = new Map<string, ClassFact>();
  const queue = [...named];
  for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
    const id = classIdOf(packageName, name);
    const parent = lineOf(name);
    if (found.has(id) || isBuiltin(id) || parent === undefined) continue;
    found.set(id, {
      id,
      name,
      parent: classIdOf(packageName, parent),
      open: false,
      fields: [],
    });
    queue.push(parent);
  }
  return [...found.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * The classes of a table whose lines say `inheritedFacts: false` (TypeORM's `MongoRepository`):
 * a call on one of them, or on a class that extends one, of a method it inherits takes none of
 * the declaring class's facts.
 */
function closedClasses(table: Readonly<Record<string, FunctionFacts>>): ReadonlySet<string> {
  return new Set(
    Object.entries(table).flatMap(([name, line]) => (line.inheritedFacts === false ? [name] : [])),
  );
}

/** A line a table has for a call: its module (the table's key), its name and the line. */
type Line = { readonly package: string; readonly name: string; readonly fact: FunctionFacts };

/**
 * The line of `facts` for a call: the one whose key resolves to the called declaration, unless
 * the call's receiver is, or extends, a class of the same module whose line says
 * `inheritedFacts: false`: then that class's own line for the method (`MongoRepository.save`), or
 * for every method (`MongoRepository.*`), or none.
 */
function lineFor(
  types: Pick<TypeQueries, "factTarget" | "isOrExtends">,
  facts: PackageFactsConfig,
  call: PackageCall,
): Line | undefined {
  const found = factLineOf(types, facts, call.node, receiverOf(call));
  if (found === undefined) return undefined;
  const table = facts[found.package] ?? {};
  const closed = closedClasses(table);
  const names = pathOf(call.node);
  const [owner] = names;
  const last = names.at(-1);
  if (closed.size === 0 || owner === undefined || last === undefined || names.length < 2) {
    return found;
  }
  if (call.receiverClass === undefined) return found;
  const nearest = call.receiverClass(new Set([...closed, owner]));
  // The receiver's class is not read: the declaring class's line is not known to hold for it.
  if (nearest === undefined) return undefined;
  if (nearest === owner) return found;
  // The class's own line for the method, else its line for every method (`MongoRepository.*`).
  for (const name of [`${nearest}.${last}`, `${nearest}.${WILDCARD}`]) {
    const fact = table[name];
    if (fact !== undefined) return { package: found.package, name, fact };
  }
  return undefined;
}

/** The value a method is called on (`repo` in `repo.save()`); undefined for a bare call. */
function receiverOf(call: { readonly through?: ts.Node | undefined }): ts.Expression | undefined {
  const { through } = call;
  return through !== undefined && ts.isPropertyAccessExpression(through)
    ? through.expression
    : undefined;
}

/** A line that states what the call throws or rejects with; other lines say nothing of it. */
function statesErrors(fact: FunctionFacts | undefined): fact is FunctionFacts {
  return fact !== undefined && (fact.throws !== undefined || fact.rejects !== undefined);
}

// ---- calls the facts say throw nothing ---------------------------------------------------------

/** The calls the facts say throw nothing (`QuietCall`). */
export type Quiet = { readonly test: QuietCall };

function says(fact: FunctionFacts | undefined): "nothing" | "something" | undefined {
  if (fact === undefined) return undefined;
  return fact.throws?.length === 0 && (fact.rejects ?? []).length === 0 ? "nothing" : "something";
}

/**
 * The calls into packages that the facts the packs ship say throw and reject with nothing
 * (`throws: []`, as the React pack says of React's hooks), unless the config's own `facts` has a
 * line for the function: that line is read instead, as the resolver reads it.
 */
export function quietCalls(
  ctx: Pick<FileContext, "facts" | "shippedFacts"> & {
    readonly types: Pick<TypeQueries, "factTarget" | "isOrExtends">;
  },
): Quiet {
  // Without a shipped line that says so, no call is quiet: nothing to look up.
  const none = !Object.values(ctx.shippedFacts).some((functions) =>
    Object.values(functions).some((fact) => says(fact) === "nothing"),
  );
  return {
    test: (call) =>
      !none &&
      factLineOf(ctx.types, ctx.facts, call.node, receiverOf(call)) === undefined &&
      says(factLineOf(ctx.types, ctx.shippedFacts, call.node, receiverOf(call))?.fact) ===
        "nothing",
  };
}

// ---- the resolver -------------------------------------------------------------------------------

/** Finds the facts of the calls into packages of the file `ctx` summarizes. */
export function packageResolver(
  ctx: Pick<FileContext, "file" | "facts" | "shippedFacts" | "withheldFacts" | "types">,
): PackageResolver {
  const versions = new Map<string, string>();
  const versionOf = (name: string): string => {
    let known = versions.get(name);
    if (known === undefined) {
      const read = packageVersionOf({ file: ctx.file }, name);
      known = read.kind === "exact" ? read.version : "";
      versions.set(name, known);
    }
    return known;
  };
  return (call) => {
    const version = versionOf(call.name);
    // The `facts` line a hint would give, and what it states: the function called decides it.
    const lineSide = factSideOf(ctx.types, call, call.through);
    const promise = lineSide === "rejects";
    const key = factKeyOf(ctx.types, call, call.through);
    const base = { name: call.name, version, key, side: lineSide };
    const facts = (source: PackageFacts["source"], sides: Sides): PackageFacts => ({
      ...base,
      source,
      ...sides,
    });
    // Not known: on the side a line would state, so its hint gives that line (`configured`).
    const unknown = (reason: string): PackageFacts => {
      const set = side([], [reason]);
      return facts(
        "unknown",
        promise ? { throws: NOTHING, rejects: set } : { throws: set, rejects: set },
      );
    };
    const stated = (line: Line, source: "config" | "shipped") => {
      const sides = configured(line.fact, call.name, promise);
      const named = [...sides.throws.classes, ...sides.rejects.classes].flatMap((id) =>
        id.startsWith(packageClassId(call.name, "")) ? [id.slice(id.indexOf("#") + 1)] : [],
      );
      const classes = statedClasses(
        ctx.facts[line.package],
        ctx.shippedFacts[line.package],
        call.name,
        named,
      );
      return { facts: facts(source, sides), classes };
    };
    // A line that states no kind of error (`neverRejects` alone) says nothing of what the call throws.
    const own = lineFor(ctx.types, ctx.facts, call);
    if (own !== undefined && statesErrors(own.fact)) return stated(own, "config");
    // A line left out for this project's version: not checked, never read as another version's.
    const withheld = (source: WithheldFacts["source"]): WithheldFacts | undefined =>
      ctx.withheldFacts.find((left) => {
        if (left.source !== source) return false;
        const line = lineFor(ctx.types, { [left.package]: left.functions }, call);
        return source === "config" ? line !== undefined : statesErrors(line?.fact);
      });
    const ownLeft = withheld("config");
    if (ownLeft !== undefined) return { facts: unknown(ownLeft.reason), classes: [] };
    const shipped = lineFor(ctx.types, ctx.shippedFacts, call);
    if (shipped !== undefined && statesErrors(shipped.fact)) return stated(shipped, "shipped");
    const packLeft = withheld("shipped");
    if (packLeft !== undefined) return { facts: unknown(packLeft.reason), classes: [] };
    return { facts: unknown(NOT_STATED), classes: [] };
  };
}
