/**
 * Facts lines are tied to the versions of their package they hold for: the config's by
 * `"@versions"`, a pack's by `Plugin.factsVerified`. In a file whose project runs another version,
 * or one whose version is not known, a package's lines are left out (`WithheldFacts`), so a call
 * they would name is "not checked" instead of read with facts of another version.
 */
import path from "node:path";
import { packageOfModule } from "./package-facts.js";
import type { FunctionFacts, PackageFactsConfig, VerifiedFacts, WithheldFacts } from "./types.js";
import { packageVersionOf, versionSatisfies } from "./unread.js";
import type { PackageVersionRead, Unread } from "./unread.js";

/** The facts a file's rules read: those that hold for its project's versions, and those left out. */
export type FileFacts = {
  readonly facts: PackageFactsConfig;
  readonly shippedFacts: PackageFactsConfig;
  readonly withheldFacts: readonly WithheldFacts[];
};

/** The facts of each file, and what they depend on besides the file, for the cache key. */
export type FactsGate = {
  at(file: string): FileFacts;
  /** The ranges, and what they decide at the config's folder. */
  readonly key: unknown;
};

/** `` `0.3.17` to `1.1.2` `` for `>=0.3.17 <=1.1.2`; any other range as written, in backticks. */
export function rangeText(range: string): string {
  const bounds = /^>=\s*(\S+)\s+<=\s*(\S+)$/.exec(range.trim());
  return bounds?.[1] !== undefined && bounds[2] !== undefined
    ? `\`${bounds[1]}\` to \`${bounds[2]}\``
    : `\`${range}\``;
}

/** What the project runs, after "; ": `the project has \`3.4.1\``. */
function runsText(read: PackageVersionRead): string {
  if (read.kind === "exact") return `the project has \`${read.version}\``;
  if (read.kind === "range") return `the project's package.json allows \`${read.range}\``;
  return read.reason;
}

function withheld(
  source: "config" | "shipped",
  key: string,
  range: string,
  functions: Readonly<Record<string, FunctionFacts>>,
  read: PackageVersionRead,
  answer: Unread | false,
): WithheldFacts {
  const runs = runsText(read);
  // Outside the range: what to change in the facts. Not known: what makes the version known.
  const notKnown =
    answer === false
      ? undefined
      : (answer.hint ?? `install \`${key}\`, so the version it runs is known`);
  if (source === "config") {
    return {
      package: key,
      source,
      functions,
      reason: `the facts stated for \`${key}\` are for ${rangeText(range)}; ${runs}`,
      hint:
        notKnown ??
        `check the facts for \`${key}\` against the version the project runs, then add that version to their \`"@versions"\``,
    };
  }
  return {
    package: key,
    source,
    functions,
    reason: `stateward's facts for \`${key}\` were verified on ${rangeText(range)}; ${runs}`,
    hint:
      notKnown ??
      `state the facts for \`${key}\` in the config's \`facts\`, with \`"@versions"\` set to the versions they hold for`,
  };
}

/**
 * The gate of a check: `facts` (the config's, `versions` by package) and `shipped` (the packs',
 * `verified` by package), decided once per folder.
 */
export function factsGate(input: {
  readonly facts: PackageFactsConfig;
  readonly versions: Readonly<Record<string, string>>;
  readonly shipped: PackageFactsConfig;
  readonly verified: Readonly<Record<string, VerifiedFacts>>;
  readonly configDir: string;
}): FactsGate {
  const ranged = (
    facts: PackageFactsConfig,
    rangeOf: (key: string) => string | undefined,
  ): [string, string][] =>
    Object.keys(facts).flatMap((key) => {
      const range = rangeOf(key);
      return range === undefined ? [] : [[key, range]];
    });
  const own = ranged(input.facts, (key) => input.versions[key]);
  const packs = ranged(
    input.shipped,
    (key) => (input.verified[key] ?? input.verified[packageOfModule(key)])?.verified,
  );
  const all: FileFacts = { facts: input.facts, shippedFacts: input.shipped, withheldFacts: [] };
  if (own.length === 0 && packs.length === 0) return { at: () => all, key: [] };
  const byFolder = new Map<string, FileFacts>();
  const decide = (file: string): FileFacts => {
    const folder = path.dirname(file);
    const known = byFolder.get(folder);
    if (known !== undefined) return known;
    const left: WithheldFacts[] = [];
    const filter = (
      source: "config" | "shipped",
      facts: PackageFactsConfig,
      pairs: readonly [string, string][],
    ): PackageFactsConfig => {
      const out = new Set<string>();
      for (const [key, range] of pairs) {
        const read = packageVersionOf({ file }, packageOfModule(key));
        const answer = versionSatisfies(read, range);
        if (answer === true) continue;
        out.add(key);
        left.push(withheld(source, key, range, facts[key] ?? {}, read, answer));
      }
      return out.size === 0
        ? facts
        : Object.fromEntries(Object.entries(facts).filter(([key]) => !out.has(key)));
    };
    const made: FileFacts = {
      facts: filter("config", input.facts, own),
      shippedFacts: filter("shipped", input.shipped, packs),
      withheldFacts: left,
    };
    byFolder.set(folder, made);
    return made;
  };
  const atConfig = decide(path.join(input.configDir, "stateward.config.ts"));
  return {
    at: decide,
    key: [own, packs, atConfig.withheldFacts.map((one) => [one.source, one.package, one.reason])],
  };
}
