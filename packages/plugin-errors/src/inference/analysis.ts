import type { AnalysisContext, FactKey, Json, Location, PluginAnalysis } from "@stateward/core";
import { builtinName, builtinParent, isBuiltin } from "./builtins.js";
import { summarizeWithPackages } from "./project.js";
import { analyse } from "./solve.js";
import type { Analysis, Source, Thrown, UnknownFact } from "./solve.js";
import type { ClassFact, Effect } from "./summary.js";

/*
 * `errors/throws`: what the pack works out about each function, published for the project rules
 * of other packs. It is the same summaries and the same solver as the pack's own
 * rules, so a rule that reads it cannot disagree with them.
 */

export type { UnknownFact };

/** A place the analysis could not follow, and why. */
export type ThrowsUnknown = {
  readonly location: Location;
  /** The code there, as written: `api.get(id)`. */
  readonly text: string;
  /** Why it is not followed: `no declaration`, `its errors are not stated`. */
  readonly reason: string;
  /**
   * The package whose facts the unknown comes from, when it does: the module of the `facts` key
   * that names the function (`axios`, `node:path`), else the package.
   */
  readonly package?: string;
  /**
   * What decides it: the `facts` line a package call needs (`unstated`, or `withheld` when the
   * config's line is for other versions), a package call no key can name (`unnamed`), or a callee
   * typed `any` (`untyped`). Absent for the other places.
   */
  readonly fact?: UnknownFact;
};

/**
 * A class in a set of errors, by id: `builtin:TypeError` for a class of the platform (a named
 * `DOMException` is `builtin:DOMException:AbortError`), `package:<name>#<class>` for a package's
 * class, and the symbol id of a class of the project (`SymbolRef.id`). `certain` is false when the
 * error may have been handled by a test the analysis does not read (`if (isNotFound(e)) return`),
 * as the pack's own rules count it: they report only the certain ones.
 */
export type ThrownClass = {
  readonly id: string;
  readonly certain: boolean;
  /**
   * Where the error is made, in the deepest function of the project the analysis follows it to:
   * a `throw` (`kind: "throw"`), or a call of the platform or of a package that throws or rejects
   * with it (`kind: "call"`). Absent when only a `@throws` tag names the class.
   */
  readonly origin?: ThrowOrigin;
};

/**
 * `text`: for a call, the function it calls as written (`api.get`); absent for a `throw`.
 * `platform`: the call is into the platform (TypeScript's lib, Node's types, the config's
 * `platform`), not into a package or a declaration of the project.
 */
export type ThrowOrigin =
  | { readonly kind: "throw"; readonly location: Location }
  | {
      readonly kind: "call";
      readonly location: Location;
      readonly text: string;
      /** Whether the call throws the error or returns a promise that rejects with it. */
      readonly side: "throws" | "rejects";
      readonly platform?: true;
    };

/** A set of errors: the classes in it, and why the rest of it is unknown. */
export type ThrownErrors = {
  /** Sorted by id. */
  readonly classes: readonly ThrownClass[];
  /** The places not followed, in file order: none when the set is exactly `classes`. */
  readonly unknown: readonly ThrowsUnknown[];
  /** Present when more places were not followed than `unknown` lists. */
  readonly more?: true;
};

/** What calling one function can throw, and what the promise it returns can reject with. */
export type FunctionThrows = {
  /** The function's name and where its name is. */
  readonly name: string;
  readonly location: Location;
  readonly throws: ThrownErrors;
  readonly rejects: ThrownErrors;
};

/**
 * The analysis `errors/throws`: every named function of the project, by the symbol id of its
 * declaration (`SymbolRef.id`, as `TypeQueries.symbolAt` gives it), sorted by id. A function's
 * `@throws` tags, when it has them, are what it throws; otherwise its body is followed through
 * the calls it makes, into other files and into packages.
 */
export type ThrowsAnalysis = {
  readonly functions: Readonly<Record<string, FunctionThrows>>;
  /**
   * Every class the functions name, and every class those extend, by id: so a reader can tell
   * that a class extends another (`NotFound extends HttpException`).
   */
  readonly classes: Readonly<Record<string, ClassInfo>>;
};

/**
 * A class of `ThrowsAnalysis.classes`: its name, the id of the class it extends (null for none),
 * and `open` when what it extends cannot be followed (a mixin, a name that does not resolve, a
 * class the summaries do not describe), so whether it is a subclass of another is not known.
 */
export type ClassInfo = {
  readonly name: string;
  readonly parent: string | null;
  readonly open: boolean;
  /** The instance properties the class declares itself (`ClassFact.fields`); empty when not read. */
  readonly fields: readonly string[];
  /** With `open`: the parent's name as its declaration writes it, when it does not resolve. */
  readonly declared?: string;
  /** With `open`, for a package's class: the package's version that runs, when it is known. */
  readonly version?: string;
  /** With `open`, for a package's class: the `facts` key that names it (`ClassFact.key`). */
  readonly key?: FactKey;
};

function unknownOf(source: Source): ThrowsUnknown {
  return {
    location: { file: source.file, start: source.start, end: source.end },
    text: source.text,
    reason: source.reason,
    ...(source.package === undefined ? {} : { package: source.package }),
    ...(source.fact === undefined ? {} : { fact: source.fact }),
  };
}

/** The function a call names, as written: `JSON.parse` for the leaf text `JSON.parse(…)`. */
function calledText(text: string): string {
  return text.endsWith("(…)") ? text.slice(0, -"(…)".length) : text;
}

/** The effects of a list and of everything nested in it (try bodies, catches, `finally`), in order. */
function* leaves(effects: readonly Effect[]): Generator<Effect> {
  for (const effect of effects) {
    if (effect.k !== "try") {
      yield effect;
      continue;
    }
    yield* leaves(effect.body);
    const { handler } = effect;
    if (handler !== null) {
      yield* leaves(handler.pre);
      for (const branch of handler.branches) yield* leaves(branch.body);
      if (handler.otherwise !== null) yield* leaves(handler.otherwise);
      yield* leaves(handler.after);
    }
    yield* leaves(effect.fin);
  }
}

/**
 * Where a class a function throws is made, following the first call that brings it into the
 * function it calls (`ThrownClass.origin`). Computed for the published analysis only: the solve's
 * results hold no offsets, so an edit that only moves code does not re-solve the callers.
 */
function originFinder(analysis: Analysis): (fn: string, id: string) => ThrowOrigin | undefined {
  const memo = new Map<string, ThrowOrigin | null>();
  const find = (fn: string, id: string, visiting: Set<string>): ThrowOrigin | undefined => {
    const key = `${fn}\u0000${id}`;
    const known = memo.get(key);
    if (known !== undefined) return known ?? undefined;
    if (visiting.has(fn)) return undefined;
    visiting.add(fn);
    const entry = analysis.functions.get(fn);
    let found: ThrowOrigin | undefined;
    for (const effect of leaves(
      entry === undefined ? [] : [...entry.fact.body, ...entry.fact.returns],
    )) {
      if (entry === undefined) break;
      const location = (at: readonly [number, number]): Location => ({
        file: entry.file,
        start: at[0],
        end: at[1],
      });
      if (effect.k === "class" && effect.id === id) {
        // A class leaf with a call's text is a built-in call that throws it.
        found =
          effect.text === null
            ? { kind: "throw", location: location(effect.at) }
            : {
                kind: "call",
                location: location(effect.at),
                text: calledText(effect.text),
                side: "throws",
                ...(effect.platform === true ? { platform: true } : {}),
              };
      } else if (effect.k === "package" && effect.facts[effect.part].classes.includes(id)) {
        found = {
          kind: "call",
          location: location(effect.at),
          text: calledText(effect.text),
          side: effect.part,
          ...(effect.platform === true ? { platform: true as const } : {}),
        };
      } else if (effect.k === "call") {
        const result = analysis.results.get(effect.id);
        const sides =
          effect.part === "both" ? [result?.throws, result?.rejects] : [result?.[effect.part]];
        if (sides.some((side) => side?.classes.has(id) === true)) {
          found = find(effect.id, id, visiting);
        }
      }
      if (found !== undefined) break;
    }
    visiting.delete(fn);
    memo.set(key, found ?? null);
    return found;
  };
  return (fn, id) => find(fn, id, new Set());
}

function errorsOf(set: Thrown, origin: (id: string) => ThrowOrigin | undefined): ThrownErrors {
  return {
    classes: [...set.classes].map(([id, certain]) => {
      const at = origin(id);
      return at === undefined ? { id, certain } : { id, certain, origin: at };
    }),
    unknown: set.unknowns.map(unknownOf),
    ...(set.more ? { more: true as const } : {}),
  };
}

/** Solves the summaries into the published shape. */
export function throwsAnalysis(summaries: ReadonlyMap<string, Json>): ThrowsAnalysis {
  const analysis = analyse(summaries);
  const originOf = originFinder(analysis);
  const functions: Record<string, FunctionThrows> = {};
  for (const id of [...analysis.results.keys()].sort()) {
    const entry = analysis.functions.get(id);
    const result = analysis.results.get(id);
    if (entry === undefined || result === undefined) continue;
    functions[id] = {
      name: entry.fact.name,
      location: { file: entry.file, start: entry.fact.at[0], end: entry.fact.at[1] },
      throws: errorsOf(result.throws, (one) => originOf(id, one)),
      rejects: errorsOf(result.rejects, (one) => originOf(id, one)),
    };
  }
  return { functions, classes: classesOf(functions, analysis.classes) };
}

/** What the analysis knows of a class id: a class of the platform, a summarized class, or neither. */
function classInfo(id: string, known: ReadonlyMap<string, ClassFact>): ClassInfo {
  if (isBuiltin(id)) {
    return { name: builtinName(id), parent: builtinParent(id), open: false, fields: [] };
  }
  const fact = known.get(id);
  if (fact !== undefined) {
    return {
      name: fact.name,
      parent: fact.parent,
      open: fact.open,
      fields: fact.fields,
      ...(fact.declared === undefined ? {} : { declared: fact.declared }),
      ...(fact.version === undefined ? {} : { version: fact.version }),
      ...(fact.key === undefined ? {} : { key: fact.key }),
    };
  }
  return { name: id.slice(id.lastIndexOf("#") + 1), parent: null, open: true, fields: [] };
}

/** Every class the functions name, with their ancestors, sorted by id. */
function classesOf(
  functions: Readonly<Record<string, FunctionThrows>>,
  known: ReadonlyMap<string, ClassFact>,
): Record<string, ClassInfo> {
  const found = new Map<string, ClassInfo>();
  const add = (start: string): void => {
    // A class that (wrongly) extends itself stops at the first id seen again.
    for (let id: string | null = start; id !== null && !found.has(id);) {
      const info = classInfo(id, known);
      found.set(id, info);
      id = info.parent;
    }
  };
  for (const one of Object.values(functions)) {
    for (const thrown of [...one.throws.classes, ...one.rejects.classes]) add(thrown.id);
  }
  return Object.fromEntries([...found].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** `Plugin.analyses.throws` of the errors pack. */
export const throws: PluginAnalysis = {
  summarize: (ctx: AnalysisContext) => summarizeWithPackages(ctx),
  solve: throwsAnalysis,
};
