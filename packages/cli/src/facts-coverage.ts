import { PLACEHOLDER_CLASS, WILDCARD, factKeyText, neededSides } from "@stateward/core/internal";
import type {
  FactNeed,
  FactSide,
  Finding,
  UnnamedFact,
  UnstatedPlace,
} from "@stateward/core/internal";
import { plural } from "./format.js";

/**
 * `stateward coverage --facts` (R128): the package functions and classes whose errors no `facts`
 * line states, from the places that need a line: the "not checked" findings (`Finding.needs`) and
 * the places rules judged without them (`CheckResult.unstated`). By package, then class, the ones
 * that decide the most places first, and a block of lines to paste with the value left for the
 * developer. stateward never guesses a value.
 */

/** A place that needs a `facts` line: a "not checked" finding, or a place judged without it. */
type Place = { readonly needs?: readonly FactNeed[]; readonly unnamed?: readonly UnnamedFact[] };

/** A function of a class, with the findings a line for it alone decides. */
export type FactMethod = { readonly name: string; readonly findings: number };

/**
 * One line to state: a function (`"ILike"`), or a class (`"Repository.*"`) when two or more of
 * its methods need one; a class line decides every finding of its methods.
 */
export type FactEntry = {
  readonly key: string;
  readonly grain: "function" | "class";
  readonly findings: number;
  readonly states: readonly FactSide[];
  /** With `class`: its methods the findings name. */
  readonly methods: readonly FactMethod[];
};

export type FactPackage = {
  readonly module: string;
  /** The package's version the project runs; absent when it is not known. */
  readonly version?: string;
  /** The findings any of its lines decides. */
  readonly findings: number;
  readonly entries: readonly FactEntry[];
};

/** A call no `facts` key can name (`Finding.unnamed`): why, and the findings it decides. */
export type UnnamedEntry = {
  readonly name: string;
  readonly reason: string;
  readonly findings: number;
};

export type FactsCoverage = {
  readonly packages: readonly FactPackage[];
  /** The calls that cannot be named in `facts`: listed apart, with no line. */
  readonly unnamed: readonly UnnamedEntry[];
};

type Group = { findings: Set<Place>; states: Set<FactSide> };

function group(map: Map<string, Group>, key: string, finding: Place, need: FactNeed): void {
  const known = map.get(key) ?? { findings: new Set(), states: new Set() };
  known.findings.add(finding);
  for (const side of need.states) known.states.add(side);
  map.set(key, known);
}

/** The class of a function's key (`Repository` of `Repository.save`); undefined for one alone. */
function classOf(name: string): string | undefined {
  const at = name.lastIndexOf(".");
  return at <= 0 ? undefined : name.slice(0, at);
}

/** Most findings first, then by name, so the order does not depend on the check's. */
function ranked<T extends { findings: number }>(items: T[], name: (item: T) => string): T[] {
  return items.sort((a, b) => b.findings - a.findings || name(a).localeCompare(name(b)));
}

export function buildFactsCoverage(
  findings: readonly Finding[],
  unstated: readonly UnstatedPlace[] = [],
): FactsCoverage {
  type Module = { version?: string; findings: Set<Place>; functions: Map<string, Group> };
  const modules = new Map<string, Module>();
  const unnamed = new Map<string, { name: string; reason: string; findings: Set<Place> }>();
  const places: Place[] = [
    ...findings.flatMap((finding) => (finding.kind === "unknown" ? [finding] : [])),
    ...unstated,
  ];
  for (const finding of places) {
    for (const one of finding.unnamed ?? []) {
      const key = `${one.name}\u0000${one.reason}`;
      const entry = unnamed.get(key) ?? { ...one, findings: new Set<Place>() };
      entry.findings.add(finding);
      unnamed.set(key, entry);
    }
    for (const need of finding.needs ?? []) {
      const entry: Module = modules.get(need.module) ?? {
        findings: new Set(),
        functions: new Map(),
      };
      if (entry.version === undefined && need.version !== undefined) entry.version = need.version;
      entry.findings.add(finding);
      group(entry.functions, need.name, finding, need);
      modules.set(need.module, entry);
    }
  }
  const packages = [...modules].map(([module, entry]): FactPackage => {
    const classes = new Map<string, Map<string, Group>>();
    const alone: [string, Group][] = [];
    for (const [name, one] of entry.functions) {
      const owner = classOf(name);
      if (owner === undefined) {
        alone.push([name, one]);
        continue;
      }
      classes.set(owner, (classes.get(owner) ?? new Map<string, Group>()).set(name, one));
    }
    const entries: FactEntry[] = [];
    for (const [owner, methods] of classes) {
      // One method: its own line says as much, and claims nothing of the class's other methods.
      if (methods.size === 1) {
        alone.push(...methods);
        continue;
      }
      const all = new Set([...methods.values()].flatMap((one) => [...one.findings]));
      const states = new Set([...methods.values()].flatMap((one) => [...one.states]));
      entries.push({
        key: `${owner}.${WILDCARD}`,
        grain: "class",
        findings: all.size,
        states: neededSides([...states]),
        methods: ranked(
          [...methods].map(([name, one]) => ({ name, findings: one.findings.size })),
          (one) => one.name,
        ),
      });
    }
    for (const [name, one] of alone) {
      entries.push({
        key: name,
        grain: "function",
        findings: one.findings.size,
        states: neededSides([...one.states]),
        methods: [],
      });
    }
    return {
      module,
      ...(entry.version === undefined ? {} : { version: entry.version }),
      findings: entry.findings.size,
      entries: ranked(entries, (one) => one.key),
    };
  });
  return {
    packages: ranked(packages, (one) => one.module),
    unnamed: ranked(
      [...unnamed.values()].map(({ name, reason, findings: decided }) => ({
        name,
        reason,
        findings: decided.size,
      })),
      (one) => one.name,
    ),
  };
}

/** The lines to paste into the config's `facts`, each with the value left for the developer. */
export function factsBlock(report: FactsCoverage): string {
  const lines = ["facts: {"];
  for (const one of report.packages) {
    lines.push(`  ${JSON.stringify(one.module)}: {`);
    if (one.version !== undefined) lines.push(`    "@versions": ${JSON.stringify(one.version)},`);
    for (const entry of one.entries) {
      const value = entry.states
        .map((side) => `${side}: [${JSON.stringify(PLACEHOLDER_CLASS)}]`)
        .join(", ");
      lines.push(
        `    ${factKeyText(entry.key)}: { ${value} }, // the class it ${entry.states.length > 1 ? "throws or rejects with" : entry.states.includes("throws") ? "throws" : "rejects with"}, or []: none; decides ${String(entry.findings)}`,
      );
    }
    lines.push("  },");
  }
  lines.push("},");
  return lines.join("\n");
}

export function formatFactsCoverageJson(report: FactsCoverage): string {
  return JSON.stringify({ ...report, block: factsBlock(report) }, null, 2);
}

/** The calls no key can name, each with the findings it leaves not checked and why. */
function unnamedLines(report: FactsCoverage): string[] {
  if (report.unnamed.length === 0) return [];
  return [
    "Package calls that cannot be named in `facts`, so no line can state them:",
    ...report.unnamed.map((one) => `  ${one.name}  ${String(one.findings)}  (${one.reason})`),
    "",
  ];
}

export function formatFactsCoveragePretty(report: FactsCoverage): string {
  if (report.packages.length === 0) {
    const unnamed = unnamedLines(report);
    return unnamed.length === 0 ? "No package call needs a `facts` line.\n" : unnamed.join("\n");
  }
  const lines = [
    "Package calls whose errors no `facts` line states, by the places each line decides:",
    "",
  ];
  for (const one of report.packages) {
    const version = one.version === undefined ? "" : ` ${one.version}`;
    lines.push(`${one.module}${version}: ${plural(one.findings, "place")}`);
    for (const entry of one.entries) {
      lines.push(`  ${entry.key}  ${String(entry.findings)}`);
      for (const method of entry.methods) {
        lines.push(`    ${method.name}  ${String(method.findings)}`);
      }
    }
    lines.push("");
  }
  lines.push(...unnamedLines(report));
  lines.push(
    `Paste into the config's \`facts\`, then replace each \`${PLACEHOLDER_CLASS}\` with the class the call throws, or the list with \`[]\` when it throws none:`,
    "",
    factsBlock(report),
    "",
  );
  return lines.join("\n");
}
