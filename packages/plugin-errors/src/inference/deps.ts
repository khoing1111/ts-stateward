import type { EditorContributions, FactSource, Json, LibraryUse } from "@stateward/core";
import { readSummary } from "./summary.js";
import type { Effect, PackageFacts } from "./summary.js";

type LibraryFacts = NonNullable<EditorContributions["libraryFacts"]>;

/**
 * The analysis whose summaries hold the throws facts: the pack's rules, its editor contributions
 * and other packs (through its solved value) all read this one copy.
 */
export const THROWS_ANALYSIS = "errors/throws";

/** The rules whose results the editor shows the throws facts for: when one of them ran. */
const FACT_RULES = [
  "errors/throws-doc-mismatch",
  "errors/render-throw-without-boundary",
  "errors/catch-misses-error",
] as const;

/**
 * The throws facts of the last full check (`errors/throws`'s summaries), when one of the rules
 * that show them ran; undefined otherwise. Another rule that reads the analysis (`must-handle-error`)
 * does not turn the hover and hints on.
 */
export function factSummaries(input: {
  projectSummaries(ruleId: string): ReadonlyMap<string, Json> | undefined;
}): ReadonlyMap<string, Json> | undefined {
  return FACT_RULES.some((ruleId) => input.projectSummaries(ruleId) !== undefined)
    ? input.projectSummaries(THROWS_ANALYSIS)
    : undefined;
}

function collect(effects: readonly Effect[], into: PackageFacts[]): void {
  for (const effect of effects) {
    if (effect.k === "package") into.push(effect.facts);
    else if (effect.k === "try") {
      collect(effect.body, into);
      collect(effect.fin, into);
      const handler = effect.handler;
      if (handler !== null) {
        collect(handler.pre, into);
        for (const branch of handler.branches) collect(branch.body, into);
        collect(handler.otherwise ?? [], into);
        collect(handler.after, into);
      }
    }
  }
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Every package function the project calls, with where its throws facts come from and why what
 * is unknown is unknown (`stateward deps`), from the last full check.
 */
export function packagesCalled(summaries: ReadonlyMap<string, Json>): readonly LibraryUse[] {
  const found: PackageFacts[] = [];
  for (const value of summaries.values()) {
    const summary = readSummary(value);
    if (summary === undefined) continue;
    for (const fact of summary.functions) {
      collect(fact.body, found);
      collect(fact.returns, found);
    }
    collect(summary.module, found);
  }
  const byPackage = new Map<
    string,
    { version: string; functions: Map<string, { source: FactSource; unknown: Set<string> }> }
  >();
  for (const facts of found) {
    const key = `${facts.name}\u0000${facts.version}`;
    const entry = byPackage.get(key) ?? {
      version: facts.version,
      functions: new Map<string, { source: FactSource; unknown: Set<string> }>(),
    };
    byPackage.set(key, entry);
    const fn = entry.functions.get(facts.key.name) ?? {
      source: facts.source,
      unknown: new Set<string>(),
    };
    entry.functions.set(facts.key.name, fn);
    for (const reason of [...facts.throws.unknown, ...facts.rejects.unknown])
      fn.unknown.add(reason);
  }
  return [...byPackage]
    .sort(([a], [b]) => compare(a, b))
    .map(([key, entry]) => ({
      package: key.slice(0, key.indexOf("\u0000")),
      version: entry.version,
      functions: [...entry.functions]
        .sort(([a], [b]) => compare(a, b))
        .map(([name, fn]) => ({ name, source: fn.source, unknown: [...fn.unknown].sort() })),
    }));
}

export const libraryFacts: LibraryFacts = (input) => {
  const summaries = factSummaries(input);
  return summaries === undefined ? [] : packagesCalled(summaries);
};
