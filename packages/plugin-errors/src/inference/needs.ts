import { neededSides } from "@stateward/core";
import type { FactNeed, UnnamedFact } from "@stateward/core";
import type { UnknownFact } from "./solve.js";

/** What a "not checked" finding carries for the places it depends on (`Finding.needs`, `unnamed`). */
export type DecidingFacts = {
  needs?: readonly FactNeed[];
  unnamed?: readonly UnnamedFact[];
};

/**
 * The `facts` lines that decide a finding, one per call, from every unknown it depends on whose
 * call no line states: a call met on both sides needs the one side `neededSides` picks. The
 * package calls no key can name are listed apart, once each, with why.
 */
export function decidingFacts(
  unknowns: Iterable<{ readonly fact?: UnknownFact | undefined }>,
): DecidingFacts {
  const needs = new Map<string, FactNeed>();
  const unnamed = new Map<string, UnnamedFact>();
  for (const { fact } of unknowns) {
    if (fact?.kind === "unstated") {
      const { need } = fact;
      const key = `${need.module}\u0000${need.name}`;
      const known = needs.get(key);
      const states = neededSides([...(known?.states ?? []), ...need.states]);
      needs.set(key, { ...(known ?? need), states });
    } else if (fact?.kind === "unnamed") {
      unnamed.set(`${fact.unnamed.name}\u0000${fact.unnamed.reason}`, fact.unnamed);
    }
  }
  return {
    ...(needs.size === 0 ? {} : { needs: [...needs.values()] }),
    ...(unnamed.size === 0 ? {} : { unnamed: [...unnamed.values()] }),
  };
}
