import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createChecker, parseConfig } from "@stateward/core";
import type {
  Checker,
  FactTarget,
  Json,
  Plugin,
  ProjectContext,
  RuleSetting,
} from "@stateward/core";
import { errors } from "../src/index.js";
import { catchMissesError } from "../src/catch-misses-error.js";
import { throws } from "../src/inference/analysis.js";
import { analyse } from "../src/inference/solve.js";
import { quietCalls } from "../src/inference/packages.js";
import ts from "@stateward/core/typescript";
import { fixture } from "./helpers.js";

const DIR = fixture("inference");

function checker(plugins: readonly Plugin[], rules: Record<string, RuleSetting> = {}): Checker {
  const parsed = parseConfig({ preset: "recommended", plugins, rules }, DIR);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return createChecker({ config: parsed.value, cwd: DIR });
}

/** The hover on the `occurrence`-th `name` in `file` (0 for the first). */
function hoverOn(target: Checker, file: string, name: string, occurrence = 0): string | undefined {
  const full = path.join(DIR, file);
  const text = readFileSync(full, "utf8");
  let at = -1;
  for (let i = 0; i <= occurrence; i++) at = text.indexOf(name, at + 1);
  return target.hover(full, at).join("\n\n") || undefined;
}

const solved = checker([errors()]);
solved.check();

const cases: readonly (readonly [string, string, string, string])[] = [
  ["direct throws", "direct.ts", "function direct", "throws: NotFoundError"],
  ["built-ins", "direct.ts", "function builtins", "throws: SyntaxError | URIError"],
  ["nothing", "direct.ts", "function nothing", "throws nothing known"],
  ["a method of a built-in type", "direct.ts", "const arrow", "throws: RangeError"],
  [
    "calls into another file",
    "calls.ts",
    "function viaCalls",
    "throws: NotFoundError | SyntaxError | URIError",
  ],
  ["a catch with no rethrow", "caught.ts", "function caughtAll", "throws nothing known"],
  ["a partial instanceof chain", "caught.ts", "function partial", "throws: SyntaxError | URIError"],
  [
    "caught and rethrown",
    "caught.ts",
    "function rethrowAll",
    "throws: NotFoundError | SyntaxError | URIError",
  ],
  ["caught and wrapped", "caught.ts", "function wrapsIt", "throws: ParseError"],
  ["an else that rethrows the rest", "caught.ts", "function chain", "throws: URIError"],
  ["async rejections", "async.ts", "function load", "rejects: NotFoundError | TypeError"],
  ["an awaited call in a try", "async.ts", "function loadSafe", "throws nothing known"],
  [
    "a returned call is not caught",
    "async.ts",
    "function loadUnawaited",
    "rejects: NotFoundError | TypeError",
  ],
  ["a floating promise", "async.ts", "function floating", "throws nothing known"],
  ["then", "async.ts", "function withThen", "rejects: NotFoundError | SyntaxError | TypeError"],
  ["catch", "async.ts", "function withCatch", "throws nothing known"],
  ["Promise.all over map", "async.ts", "function loadAll", "rejects: NotFoundError | TypeError"],
  ["a held promise", "async.ts", "function held", "rejects: NotFoundError | TypeError"],
  [
    "fetch with a signal",
    "async.ts",
    "function abortable",
    "rejects: AbortError (DOMException) | TypeError",
  ],
  // `Response.json()` rejects with a SyntaxError for a body that is not JSON: the set is not
  // "NotFoundError | TypeError" (a body read can fail like `fetch`, with a TypeError).
  [
    "Response.json",
    "body.ts",
    "function getJson",
    "rejects: NotFoundError | SyntaxError | TypeError",
  ],
  ["Response.blob", "body.ts", "function getBlob", "rejects: TypeError"],
  ["map's callback", "callbacks.ts", "function parseAll", "throws: SyntaxError"],
  ["forEach with a function", "callbacks.ts", "function findEach", "throws: NotFoundError"],
  [
    "a callback parameter",
    "callbacks.ts",
    "function callsBack",
    "throws: others not known (from fn: callback of unknown origin)",
  ],
  ["recursion", "recursion.ts", "function isOdd", "throws: RangeError"],
  ["@throws {never}", "documented.ts", "function safe", "throws nothing known"],
  ["@throws overrides", "documented.ts", "function usesDeclared", "throws: ParseError"],
  [
    "an interface method",
    "unknowns.ts",
    "function user",
    "rejects: others not known (from api.getUser: no body (interface or abstract method))",
  ],
  [
    "a dynamic call",
    "unknowns.ts",
    "function dynamic",
    "throws: others not known (from fns[0]: dynamic call)",
  ],
  [
    "a package",
    "unknowns.ts",
    "function fromPackage",
    "throws: others not known (from remote: fake-lib: its errors are not stated)",
  ],
  [
    "five sources at most",
    "unknowns.ts",
    "function many",
    "throws: others not known (from a: callback of unknown origin; b: callback of unknown origin; c: callback of unknown origin; d: callback of unknown origin; e: callback of unknown origin; and 1 more)",
  ],
  // From an earlier review: promises held in a const.
  [
    "Promise.all of held promises",
    "review.ts",
    "function joined",
    "rejects: NotFoundError | ParseError",
  ],
  ["a held promise returned", "review.ts", "function returned", "rejects: NotFoundError"],
  ["then on a held promise", "review.ts", "function chained", "rejects: NotFoundError"],
  ["Promise.race of a held promise", "review.ts", "function raced", "rejects: NotFoundError"],
  ["Promise.any of a held promise", "review.ts", "function anyOf", "rejects: AggregateError"],
  ["Promise.allSettled of a held promise", "review.ts", "function settled", "throws nothing known"],
  ["a const of a const", "review.ts", "function relayed", "rejects: NotFoundError"],
  [
    "a const at the top of the module",
    "review.ts",
    "function fromModule",
    "rejects: NotFoundError",
  ],
  [
    "a reassigned let",
    "review.ts",
    "function reassigned",
    "rejects: others not known (from p: promise held in a variable)",
  ],
  [
    "a promise parameter",
    "review.ts",
    "function fromParameter",
    "rejects: others not known (from p: promise held in a variable)",
  ],
  [
    "a promise property",
    "review.ts",
    "function fromProperty",
    "rejects: others not known (from box.p: promise held in a variable)",
  ],
  // From an earlier review: callbacks of the platform.
  ["sort's comparator", "review.ts", "function sorted", "throws: ParseError"],
  ["Array.from's mapper", "review.ts", "function fromList", "throws: ParseError"],
  ["replace with a function", "review.ts", "function replaced", "throws: ParseError"],
  ["replace with a string", "review.ts", "function replacedByText", "throws nothing known"],
  ["JSON.parse's reviver", "review.ts", "function revived", "throws: ParseError | SyntaxError"],
  ["timers and microtasks run later", "review.ts", "function later", "throws nothing known"],
  ["an observer runs later", "review.ts", "function observed", "throws nothing known"],
  [
    "another call of the platform with a throwing callback",
    "review.ts",
    "function applied",
    "throws: others not known (from Reflect.apply: callback passed to `Reflect.apply` may run during the call)",
  ],
  [
    "another call of the platform with a quiet callback",
    "review.ts",
    "function appliedQuiet",
    "throws nothing known",
  ],
  // From an earlier review: fetch's options.
  ["fetch with RequestInit passed on", "review.ts", "function passedOn", "rejects: TypeError"],
  ["fetch with a spread RequestInit", "review.ts", "function spread", "rejects: TypeError"],
  [
    "fetch with a signal in the options' type",
    "review.ts",
    "function withSignal",
    "rejects: AbortError (DOMException) | TypeError",
  ],
  // From an earlier review: @throws on a function that returns a promise.
  [
    "@throws on a function returning a Promise",
    "review.ts",
    "function getUser",
    "rejects: NotFoundError",
  ],
];

describe("errors: what a function throws, on hover", () => {
  it.each(cases)("%s", (_name, file, name, expected) => {
    expect(hoverOn(solved, file, name.split(" ")[1] ?? name)).toBe(expected);
  });

  it("no longer shows the set without the SyntaxError of `Response.json()` as complete", () => {
    expect(hoverOn(solved, "body.ts", "getJson")).not.toBe("rejects: NotFoundError | TypeError");
  });

  it("answers on a call as on the declaration", () => {
    expect(hoverOn(solved, "calls.ts", "direct", 2)).toBe("throws: NotFoundError");
    expect(hoverOn(solved, "calls.ts", "builtins", 1)).toBe("throws: SyntaxError | URIError");
  });

  it("says nothing on a name that is not a function, or when the inference rules are off", () => {
    expect(hoverOn(solved, "async.ts", "response")).toBeUndefined();
    const off = checker([errors()], {
      "errors/catch-misses-error": "off",
      "errors/throws-doc-mismatch": "off",
      // The React rules solve the same facts, so the hover reads them too.
      "errors/render-throw-without-boundary": "off",
    });
    off.check();
    expect(hoverOn(off, "direct.ts", "direct")).toBeUndefined();
  });
});

describe("errors: early cut-off", () => {
  it("computes the edited file's functions, and their callers only when a result changes", () => {
    const computed: number[] = [];
    // Named as the pack, with its analysis: a rule reads the summaries of its own plugin's analysis.
    const probe: Plugin = {
      name: "errors",
      description: "counts what each solve computes",
      analyses: { throws },
      rules: {
        facts: {
          ...catchMissesError,
          check(_summaries: ReadonlyMap<string, Json>, ctx: ProjectContext) {
            computed.push(analyse(ctx.analysisSummaries("errors/throws")).computed);
          },
        },
      },
    };
    const target = checker([probe]);
    const file = path.join(DIR, "direct.ts");
    const text = readFileSync(file, "utf8");
    // The solve is kept between checks of the process (the language server's full passes), so
    // this first one may already reuse the hover tests' solve.
    target.check();

    // A comment above every function: their facts change (offsets), their results do not.
    target.check(new Map([[file, `// edited\n${text}`]]));
    expect(computed[1]).toBe(5);

    // `nothing` now throws: it and its callers (none) are computed, and the hover follows.
    const throwing = text.replace(
      "return a + 1;",
      'if (a < 0) throw new RangeError("a");\n  return a + 1;',
    );
    target.check(new Map([[file, throwing]]));
    expect(computed[2]).toBe(5);

    // `direct` throws something new: its callers in other files are computed again.
    const grown = text.replace(
      'if (id === "") throw new NotFoundError(id);',
      'if (id === "") throw new NotFoundError(id);\n  if (id === "?") throw new ParseError(id);',
    );
    target.check(new Map([[file, grown]]));
    expect(computed[3]).toBeGreaterThan(5);
  });
});

describe("calls the shipped facts say throw nothing", () => {
  // React's hooks as the React pack states them (`throws: []`), declared as `@types/react` does.
  const source = ts.createSourceFile(
    "index.d.ts",
    "declare namespace React {\n  function useState(): void;\n  function use(): void;\n}\n",
    ts.ScriptTarget.Latest,
    true,
  );
  const [space] = source.statements;
  const declared =
    space !== undefined && ts.isModuleDeclaration(space) && space.body !== undefined
      ? space.body.getChildren(source).flatMap((child) => child.getChildren(source))
      : [];
  const nodeOf = (name: string): ts.Node => {
    const found = declared.find((one) => ts.isFunctionDeclaration(one) && one.name?.text === name);
    if (found === undefined) throw new Error(`no ${name}`);
    return found;
  };
  // Another package's function of the same name: its own declaration.
  const other = ts.createSourceFile(
    "swr.d.ts",
    "declare function useState(): void;\n",
    ts.ScriptTarget.Latest,
    true,
  ).statements[0];
  if (other === undefined) throw new Error("no swr declaration");
  const call = (pkg: string, name: string) => ({
    name: pkg,
    id: `index.d.ts#React.${name}`,
    node: pkg === "react" ? nodeOf(name) : other,
    file: "index.d.ts",
    through: undefined,
  });
  const shippedFacts = { react: { useState: { throws: [] }, use: { throws: ["Error"] } } };
  // A key resolves to the declaration of its name in `react`, as the type checker resolves it.
  const types = {
    factTarget: (module: string, name: string): FactTarget =>
      module === "react"
        ? { kind: "found", declarations: new Set([nodeOf(name)]), throughReceiver: new Map() }
        : { kind: "no-module" },
    isOrExtends: () => false,
  };

  it("add nothing for a hook the facts say throws nothing, so components are not all unknown", () => {
    expect(quietCalls({ facts: {}, shippedFacts, types }).test(call("react", "useState"))).toBe(
      true,
    );
  });

  it("leave a function the facts say throws, another package, and no facts at all as they are", () => {
    expect(quietCalls({ facts: {}, shippedFacts, types }).test(call("react", "use"))).toBe(false);
    expect(quietCalls({ facts: {}, shippedFacts, types }).test(call("swr", "useState"))).toBe(
      false,
    );
    expect(quietCalls({ facts: {}, shippedFacts: {}, types }).test(call("react", "useState"))).toBe(
      false,
    );
  });

  it("read the config's own line instead, when it has one", () => {
    const facts = { react: { useState: { throws: ["RangeError"] } } };
    expect(quietCalls({ facts, shippedFacts, types }).test(call("react", "useState"))).toBe(false);
  });
});
