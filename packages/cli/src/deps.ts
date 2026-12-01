import type { FactSource, LibraryUse, ResultsCacheStats } from "@stateward/core/internal";

/**
 * `stateward deps`: per package the project
 * calls, its version, how its facts are known, how many of the functions called are mapped, and
 * why the rest is unknown, so the developer sees where a config entry would help.
 */

/** In order of trust, as a package with facts from several sources lists them. */
const SOURCES: readonly FactSource[] = ["config", "shipped", "unknown"];

/** At most this many unknown functions are named per package; the rest are counted. */
const MAX_NAMED = 3;

export type DepsRow = {
  readonly package: string;
  readonly version: string;
  /** `config`, or `config+shipped` when its functions are known from several sources. */
  readonly facts: string;
  readonly called: number;
  readonly mapped: number;
  readonly unknown: readonly { readonly function: string; readonly reasons: readonly string[] }[];
};

export function buildDeps(uses: readonly LibraryUse[]): readonly DepsRow[] {
  // Several plugins may report one package: its functions are joined, the first report of each kept.
  const byPackage = new Map<
    string,
    { use: LibraryUse; functions: Map<string, LibraryUse["functions"][number]> }
  >();
  for (const use of uses) {
    const key = `${use.package}\u0000${use.version}`;
    const entry = byPackage.get(key) ?? { use, functions: new Map() };
    byPackage.set(key, entry);
    for (const fn of use.functions)
      if (!entry.functions.has(fn.name)) entry.functions.set(fn.name, fn);
  }
  const rows = [...byPackage.values()].map(({ use, functions }): DepsRow => {
    const list = [...functions.values()];
    const sources = new Set(list.map((fn) => fn.source));
    const unknown = list
      .filter((fn) => fn.source === "unknown" || fn.unknown.length > 0)
      .map((fn) => ({ function: fn.name, reasons: fn.unknown }));
    return {
      package: use.package,
      version: use.version,
      facts: SOURCES.filter((source) => sources.has(source)).join("+"),
      called: list.length,
      mapped: list.length - unknown.length,
      unknown,
    };
  });
  return rows.sort((a, b) =>
    a.package !== b.package ? (a.package < b.package ? -1 : 1) : a.version < b.version ? -1 : 1,
  );
}

/** "a", "a and b", "a, b and c". */
function andList(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1) ?? ""}`;
}

/** `minified: get; add facts in your config`, or `1: format (calls a callback)`. */
function why(row: DepsRow): string {
  if (row.unknown.length === 0) return "";
  const reasons = new Set(row.unknown.flatMap((one) => one.reasons));
  const [only] = reasons;
  const rest = row.unknown.length - MAX_NAMED;
  const more = rest > 0 ? [`${String(rest)} more`] : [];
  const all = rest > 0 ? " (`stateward deps --format json` lists every one)" : "";
  // A facts line is keyed by the function's path, so each unknown is named.
  if (row.mapped === 0 && reasons.size === 1 && only !== undefined) {
    const named = row.unknown.slice(0, MAX_NAMED).map((one) => one.function);
    return `${only}: ${andList([...named, ...more])}; add facts in your config${all}`;
  }
  const named = row.unknown
    .slice(0, MAX_NAMED)
    .map((one) => `${one.function} (${one.reasons.join(", ")})`);
  return `${String(row.unknown.length)}: ${[...named, ...(rest > 0 ? [`and ${String(rest)} more`] : [])].join(", ")}${all}`;
}

export function formatDepsPretty(rows: readonly DepsRow[]): string {
  if (rows.length === 0) {
    return "no package facts: the project calls no package, or no rule that reads them is on\n";
  }
  const width = (header: string, values: readonly string[]): number =>
    Math.max(header.length, ...values.map((value) => value.length)) + 2;
  const packageWidth = width(
    "package",
    rows.map((row) => row.package),
  );
  const versionWidth = width(
    "version",
    rows.map((row) => row.version),
  );
  const factsWidth = width(
    "facts",
    rows.map((row) => row.facts),
  );
  const line = (cells: readonly [string, string, string, string, string, string]): string => {
    const [name, version, facts, called, mapped, unknown] = cells;
    return `${name.padEnd(packageWidth)}${version.padEnd(versionWidth)}${facts.padEnd(factsWidth)}${called.padStart(6)}${mapped.padStart(8)}  ${unknown}`.trimEnd();
  };
  return `${[
    line(["package", "version", "facts", "called", "mapped", "unknown, and why"]),
    ...rows.map((row) =>
      line([
        row.package,
        row.version === "" ? "?" : row.version,
        row.facts,
        String(row.called),
        String(row.mapped),
        why(row),
      ]),
    ),
  ].join("\n")}\n`;
}

export function formatDepsJson(rows: readonly DepsRow[]): string {
  return JSON.stringify({ packages: rows }, null, 2);
}

function size(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} bytes`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The size against the limit: `12.0 MB of 200.0 MB`. */
function sizeOf(bytes: number, limit: number): string {
  return `${size(bytes)} of at most ${size(limit)}`;
}

function files(count: number): string {
  return `${String(count)} ${count === 1 ? "file" : "files"}`;
}

/** `stateward cache stats`: the project's results cache, when it has one. */
export function formatCacheStats(results: ResultsCacheStats | undefined): string {
  const lines =
    results === undefined
      ? [
          "results cache: none for this project (it is kept in node_modules/.cache/stateward when node_modules exists, or in STATEWARD_CACHE_DIR)",
        ]
      : [
          `results cache: ${results.dir}`,
          `  ${files(results.files)}, ${sizeOf(results.bytes, results.limit)} (STATEWARD_CACHE_MAX_MB)`,
        ];
  return `${lines.join("\n")}\n`;
}

/** `stateward cache clean`: what it removed from the project's results cache. */
export function formatCacheClean(results: ResultsCacheStats | undefined): string {
  const line =
    results === undefined
      ? "no results cache for this project"
      : results.files === 0
        ? `the results cache is already empty: ${results.dir}`
        : `removed the results cache ${results.dir}: ${files(results.files)}, ${size(results.bytes)}`;
  return `${line}\n`;
}
