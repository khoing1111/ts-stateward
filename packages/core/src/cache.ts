import { createHash } from "node:crypto";
import { isQueryKind } from "./backend/program-record.js";
import type { HostQuery, ProgramRecord } from "./backend/program-record.js";
import type {
  FactNeed,
  UnnamedFact,
  UnstatedPlace,
  FactSide,
  Finding,
  Fix,
  FixForm,
  FixVerdict,
  Json,
  Location,
  PluginAnalysis,
  ReadOutcome,
  RelatedLocation,
  Rule,
  Severity,
} from "./types.js";

/**
 * The results a checker keeps between runs, by content:
 *
 * - per own file, under its dependency fingerprint (backend/fingerprints.ts), and per rule under
 *   its rule key (`ruleKey`): the findings the rule reported on that file, and a project rule's
 *   summary; with the hash of each declaration (or whole file) of another file the rules read there. A
 *   file whose fingerprint and reads are unchanged is not looked at again.
 * - per analysis a rule reads (`Plugin.analyses`), under its key (`analysisKey`): a hash of its
 *   summaries, and the fingerprint of what it solved from them; a project rule that reads it has
 *   that fingerprint in its inputs, so it is checked again only when the analysis changes.
 * - per project rule, under its rule key: a hash of all its summaries (and of the analyses it
 *   reads), and the findings its check produced from them. Equal summaries give equal findings (a project rule decides from its
 *   summaries and options alone), so an edit that leaves every summary as it was does not run
 *   the check again (early cut-off).
 *
 * In memory in the checker (the language server keeps it for its life); the CLI and the language
 * server save it to disk between runs as a `CacheSnapshot` (disk-cache.ts).
 */

/** Bumped whenever what is stored, or how a key is computed, changes. */
export const CACHE_FORMAT = 18;

/**
 * A project rule's summary of one file: the hash of its JSON text, and either that text or, once a
 * rule or a hover needed the value (a run whose summaries are all unchanged never does), the parsed
 * value alone. Keeping both held the summaries twice in the language server; the text is
 * written again from the value when the cache is saved (`summaryText`).
 */
export type CachedSummary = {
  readonly hash: string;
  form:
    | { readonly kind: "text"; readonly text: string }
    | { readonly kind: "parsed"; readonly value: Json };
};

/** A rule's mark on a reference of the ledger (`FileContext.read`), as its results keep it. */
export type RuleMark = {
  readonly ref: string;
  readonly trait: string;
  readonly outcome: ReadOutcome;
};

/**
 * What one rule produced on one file: its findings, its summary, and its marks on the references of
 * the ledger (absent when it made none).
 */
export type RuleResult = {
  findings: readonly Finding[];
  summary?: CachedSummary;
  marks?: readonly RuleMark[];
};

/** Frozen all the way down: a cached summary is shared between runs, so no rule may change it. */
export function deepFreeze(value: Json): Json {
  if (typeof value === "object" && value !== null) {
    for (const member of Object.values(value)) deepFreeze(member);
    Object.freeze(value);
  }
  return value;
}

/**
 * A summary as JSON stores it (a Map becomes `{}`, `undefined` members disappear): a project rule
 * cannot depend on a value JSON drops, and equal texts are equal summaries.
 */
export function summaryOf(value: Json): CachedSummary {
  const text = JSON.stringify(value);
  return { hash: sha1(text), form: { kind: "text", text } };
}

/** A summary read back as its text and hash (the disk cache). */
export function summaryFromText(text: string, hash: string): CachedSummary {
  return { hash, form: { kind: "text", text } };
}

/** The hash of each summary value handed out (`summaryValue`), by the value. */
const hashes = new WeakMap<object, string>();

/** The summary's value, parsed from its text once and frozen; the text is then let go. */
export function summaryValue(summary: CachedSummary): Json {
  const { form } = summary;
  if (form.kind === "parsed") return form.value;
  const parsed: unknown = JSON.parse(form.text);
  const value = deepFreeze(isJson(parsed) ? parsed : null);
  if (typeof value === "object" && value !== null) hashes.set(value, summary.hash);
  summary.form = { kind: "parsed", value };
  return value;
}

/**
 * The hash of the JSON text of a summary the engine handed to a project rule's `check`, an
 * analysis's `solve` or an editor contribution: equal hashes are equal summaries. Undefined for a
 * value the engine did not hand out (one a test built), and for `null` or a primitive.
 */
export function summaryHash(value: Json): string | undefined {
  return typeof value === "object" && value !== null ? hashes.get(value) : undefined;
}

/**
 * The summary's JSON text: kept, or written again from the parsed value. JSON text parsed and
 * written again is the same text (`JSON.stringify` wrote it), so the hash still matches it.
 */
export function summaryText(summary: CachedSummary): string {
  const { form } = summary;
  return form.kind === "text" ? form.text : JSON.stringify(form.value);
}
export type FileEntry = {
  fingerprint: string;
  rules: ReadonlyMap<string, RuleResult>;
  /**
   * What the rules on this file read of other files (`TypeQueries.declarationOf`), by read id (a
   * declaration's qualified id, or a file's own id `src/a.ts#` for its whole text:
   * `ProjectUnit.readsOf`), with each one's hash then: the entry holds while each is the same.
   */
  reads: ReadonlyMap<string, string>;
};
export type ProjectEntry = {
  /** Hash of the rule's summaries, by file. */
  inputs: string;
  findings: readonly Finding[];
  /** The places the rule judged leaving out unstated package calls (`ProjectContext.unstated`). */
  unstated?: readonly UnstatedPlace[];
  /** The rule's marks on the references its file sides handed on (`ProjectContext.read`). */
  marks?: readonly RuleMark[];
  /**
   * The summaries as the rule received them, handed to hovers (the same object while unchanged);
   * undefined until asked for when the entry came from disk.
   */
  summaries?: ReadonlyMap<string, Json>;
};

/** An analysis's last result (`ResultCache.analyses`). */
export type AnalysisEntry = {
  /** Hash of the analysis's summaries, by file. */
  inputs: string;
  /** Hash of the JSON text of what `solve` returned from them. */
  fingerprint: string;
  /** That value, kept in memory only (undefined when the entry came from disk). */
  value?: Json;
  /**
   * The summaries it was solved from, as `solve` and the publisher's own rules received them:
   * the same map while they are unchanged, so a solver's memo keyed by the map holds. Kept in
   * memory only.
   */
  summaries?: ReadonlyMap<string, Json>;
};

export type ResultCache = {
  files: Map<string, FileEntry>;
  projects: Map<string, ProjectEntry>;
  analyses: Map<string, AnalysisEntry>;
  /** By tsconfig path: what its program was built from (backend/program-record.ts). */
  programs: Map<string, ProgramRecord>;
  /**
   * Whether a fix compiles (`Checker.reviewFixes`), by a hash of the fingerprints of the files it
   * edits and its edits: equal fingerprints mean the same code around the fix, so the same verdict.
   * A fix that could not be tried is not kept.
   */
  verdicts: Map<string, Exclude<FixVerdict, { kind: "unchecked" }>>;
  /** Set when a run stored or dropped anything: only then is there something new to save. */
  changed: boolean;
  /** This run's number: one more than the run that saved the cache read back, 1 for a new one. */
  run: number;
  /**
   * The last run that used each key (`useKey`): a rule's key, an analysis's, a fix verdict's.
   * Entries under a key no recent run used are dropped when the cache is saved (`pruneUnused`).
   */
  used: Map<string, number>;
  /**
   * Told of each file as the file phase starts it and once its results are final, so a run that
   * dies keeps what it finished (the CLI's journal, disk-cache.ts). Absent: nobody is told.
   */
  progress?: FileProgress | undefined;
};

/** What the file phase tells of each file (`ResultCache.progress`). */
export type FileProgress = {
  started(file: string): void;
  /** `entry` holds `file`'s results of this run, final. */
  finished(file: string, entry: FileEntry): void;
};

/** Entries no run among the last this many used are dropped when the cache is saved. */
export const KEEP_RUNS = 3;

/** Notes that this run uses the entries under `key`, so a save keeps them. */
export function useKey(cache: ResultCache, key: string): void {
  if (cache.used.get(key) !== cache.run) cache.used.set(key, cache.run);
}

/**
 * Drops the entries under keys that none of the last `runs` runs used (`KEEP_RUNS` by default):
 * the results of a rule or an analysis under an earlier config or code, and verdicts of fixes no
 * longer shown. Without it, a cache kept every key it ever held and grew past what can be written.
 * `runs = 1` keeps only what this run used. Returns whether anything was dropped.
 */
export function pruneUnused(cache: ResultCache, runs = KEEP_RUNS): boolean {
  const oldest = cache.run - runs + 1;
  const stale = new Set([...cache.used].filter(([, last]) => last < oldest).map(([key]) => key));
  if (stale.size === 0) return false;
  for (const key of stale) cache.used.delete(key);
  // A key no run stamps (a file's own entries, such as its ignore comments) is kept with its file.
  for (const entry of cache.files.values()) {
    const rules = [...entry.rules].filter(([key]) => !stale.has(key));
    if (rules.length !== entry.rules.size) entry.rules = new Map(rules);
  }
  for (const map of [cache.projects, cache.analyses, cache.verdicts]) {
    for (const key of [...map.keys()]) if (stale.has(key)) map.delete(key);
  }
  return true;
}

export function emptyCache(): ResultCache {
  return {
    files: new Map(),
    projects: new Map(),
    analyses: new Map(),
    programs: new Map(),
    verdicts: new Map(),
    changed: false,
    run: 1,
    used: new Map(),
  };
}

export function sha1(text: string): string {
  return createHash("sha1").update(text).digest("hex");
}

/**
 * What a rule's results depend on besides the file: the rule (its id, its code and its meta), how
 * the config runs it (severity, options, add-ons) and the cache format. The rule's code is part of
 * the key so that editing a rule's `check` or `summarize` (a team's own rule in its config) misses;
 * a change only in a helper it calls is caught on disk by the implementation id
 * (implementation.ts), which the CLI's cache file must match.
 */
export function ruleKey(input: {
  id: string;
  rule: Rule;
  severity: Severity;
  options: unknown;
  addons: readonly string[];
  /** The config's facts about packages: a rule that reads them decides differently when they change. */
  facts?: unknown;
}): string {
  const { rule } = input;
  const code =
    rule.kind === "project"
      ? [rule.summarize.toString(), rule.check.toString()]
      : [rule.check.toString()];
  return sha1(
    JSON.stringify([
      CACHE_FORMAT,
      input.id,
      rule.kind,
      input.severity,
      input.options,
      input.addons,
      input.facts ?? {},
      rule.meta,
      code,
    ]),
  );
}

/**
 * What an analysis's results depend on besides the files: its id, its code, the facts about
 * packages its `summarize` reads, and the cache format.
 */
export function analysisKey(input: {
  id: string;
  analysis: PluginAnalysis;
  facts: unknown;
}): string {
  return sha1(
    JSON.stringify([
      CACHE_FORMAT,
      "analysis",
      input.id,
      input.facts,
      [input.analysis.summarize.toString(), input.analysis.solve.toString()],
    ]),
  );
}

// ---- snapshots: the cache as JSON, for the disk ------------------------------------------------

/** The cache as plain JSON. Read back with `parseSnapshot`, which checks every field. */
export type CacheSnapshot = {
  format: number;
  files: Record<
    string,
    {
      fingerprint: string;
      /** `summary` is the summary's JSON text, `hash` that text's hash. */
      rules: Record<
        string,
        {
          findings: readonly Finding[];
          summary?: string;
          hash?: string;
          marks?: readonly RuleMark[];
        }
      >;
      /** `FileEntry.reads`. */
      reads: Record<string, string>;
    }
  >;
  projects: Record<
    string,
    {
      inputs: string;
      findings: readonly Finding[];
      unstated?: readonly UnstatedPlace[];
      marks?: readonly RuleMark[];
    }
  >;
  /** `ResultCache.analyses`, without the values. */
  analyses?: Record<string, { inputs: string; fingerprint: string }>;
  programs: Record<string, ProgramRecord>;
  /** `ResultCache.verdicts`: `null` for a fix that compiles, else TypeScript's message. */
  verdicts?: Record<string, string | null>;
  /** `ResultCache.run` of the run that saved it. */
  run: number;
  /** `ResultCache.used`. */
  used: Record<string, number>;
};

type FileSnapshot = CacheSnapshot["files"][string];

function byKey<T>(entries: Iterable<readonly [string, T]>): (readonly [string, T])[] {
  return [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/** One file's results as plain JSON (`CacheSnapshot.files`); read back with `parseFileEntry`. */
export function fileSnapshot(entry: FileEntry): FileSnapshot {
  const rules: FileSnapshot["rules"] = {};
  for (const [key, result] of entry.rules) {
    rules[key] = {
      findings: result.findings,
      ...(result.summary === undefined
        ? {}
        : { summary: summaryText(result.summary), hash: result.summary.hash }),
      ...(result.marks === undefined ? {} : { marks: result.marks }),
    };
  }
  return { fingerprint: entry.fingerprint, rules, reads: Object.fromEntries(byKey(entry.reads)) };
}

function projectSnapshot(entry: ProjectEntry): CacheSnapshot["projects"][string] {
  return {
    inputs: entry.inputs,
    findings: entry.findings,
    ...(entry.unstated === undefined ? {} : { unstated: entry.unstated }),
    ...(entry.marks === undefined ? {} : { marks: entry.marks }),
  };
}

/** Everything but the files and the projects, which can be large and are written one by one. */
function smallParts(cache: ResultCache): Omit<CacheSnapshot, "files" | "projects"> {
  const analyses: NonNullable<CacheSnapshot["analyses"]> = {};
  for (const [key, entry] of cache.analyses) {
    analyses[key] = { inputs: entry.inputs, fingerprint: entry.fingerprint };
  }
  return {
    format: CACHE_FORMAT,
    run: cache.run,
    used: Object.fromEntries(byKey(cache.used)),
    analyses,
    programs: Object.fromEntries([...cache.programs]),
    verdicts: Object.fromEntries(
      byKey(cache.verdicts).map(([key, verdict]) => [
        key,
        verdict.kind === "compiles" ? null : verdict.error,
      ]),
    ),
  };
}

export function toSnapshot(cache: ResultCache): CacheSnapshot {
  const files: CacheSnapshot["files"] = {};
  for (const [file, entry] of byKey(cache.files)) files[file] = fileSnapshot(entry);
  const projects: CacheSnapshot["projects"] = {};
  for (const [key, entry] of cache.projects) projects[key] = projectSnapshot(entry);
  return { ...smallParts(cache), files, projects };
}

/**
 * The snapshot's JSON text in pieces, for a writer that never holds the whole text (a large
 * project's is more than one string can hold): `toSnapshot`'s value, one file's results per piece.
 */
export function* snapshotChunks(cache: ResultCache): Generator<string> {
  const small = JSON.stringify(smallParts(cache));
  yield `${small.slice(0, -1)},"projects":{`;
  let first = true;
  for (const [key, entry] of byKey(cache.projects)) {
    yield `${first ? "" : ","}${JSON.stringify(key)}:${JSON.stringify(projectSnapshot(entry))}`;
    first = false;
  }
  yield '},"files":{';
  first = true;
  for (const [file, entry] of byKey(cache.files)) {
    yield `${first ? "" : ","}${JSON.stringify(file)}:${JSON.stringify(fileSnapshot(entry))}`;
    first = false;
  }
  yield "}}";
}

type Fields = Readonly<Record<string, unknown>>;

function isFields(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isJson(value: unknown): value is Json {
  if (value === null) return true;
  if (typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
    return true;
  }
  if (Array.isArray(value)) return value.every(isJson);
  return isFields(value) && Object.values(value).every(isJson);
}

function parseLocation(value: unknown): Location | undefined {
  if (!isFields(value)) return undefined;
  const { file, start, end } = value;
  return typeof file === "string" && typeof start === "number" && typeof end === "number"
    ? { file, start, end }
    : undefined;
}

function parseList<T>(value: unknown, parse: (item: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const parsed: T[] = [];
  for (const item of value) {
    const one = parse(item);
    if (one === undefined) return undefined;
    parsed.push(one);
  }
  return parsed;
}

function parseRelated(value: unknown): RelatedLocation | undefined {
  if (!isFields(value) || typeof value.message !== "string") return undefined;
  const location = parseLocation(value.location);
  return location && { location, message: value.message };
}

function parseForm(value: unknown): FixForm | undefined {
  if (!isFields(value) || typeof value.title !== "string") return undefined;
  const edits = parseList(value.edits, (edit) => {
    if (!isFields(edit) || typeof edit.newText !== "string") return undefined;
    const location = parseLocation(edit.location);
    return location && { location, newText: edit.newText };
  });
  return (
    edits && {
      title: value.title,
      edits,
      // `safe: false` is kept as written: a cached finding prints exactly as a fresh one.
      ...(typeof value.safe === "boolean" ? { safe: value.safe } : {}),
      ...(value.changesType === true ? { changesType: true } : {}),
    }
  );
}

function parseFix(value: unknown): Fix | undefined {
  const form = parseForm(value);
  if (form === undefined || !isFields(value)) return undefined;
  if (value.alternatives === undefined) return form;
  const alternatives = parseList(value.alternatives, parseForm);
  return alternatives && { ...form, alternatives };
}

function isSeverity(value: unknown): value is Severity {
  return value === "error" || value === "warning" || value === "info";
}

function parseProgramRecord(value: unknown): ProgramRecord | undefined {
  if (
    !isFields(value) ||
    typeof value.inputs !== "string" ||
    !isFields(value.fingerprints) ||
    !isFields(value.reads)
  ) {
    return undefined;
  }
  const queries = parseList(value.queries, (query): HostQuery | undefined => {
    if (!Array.isArray(query) || query.length !== 3) return undefined;
    const parts: readonly unknown[] = query;
    const [kind, path, answer] = parts;
    return isQueryKind(kind) && typeof path === "string" && typeof answer === "string"
      ? [kind, path, answer]
      : undefined;
  });
  const files = parseList(value.files, (file) => (typeof file === "string" ? file : undefined));
  const fingerprints: Record<string, string> = {};
  for (const [file, fingerprint] of Object.entries(value.fingerprints)) {
    if (typeof fingerprint !== "string") return undefined;
    fingerprints[file] = fingerprint;
  }
  const reads = stringRecord(value.reads);
  const imports = parseList(value.imports, (name) => (typeof name === "string" ? name : undefined));
  if (
    queries === undefined ||
    files === undefined ||
    reads === undefined ||
    imports === undefined
  ) {
    return undefined;
  }
  // A record of a build before facts were resolved through the program has none: they are asked again.
  const facts = value.facts === undefined ? {} : stringRecord(value.facts);
  if (facts === undefined) return undefined;
  return { inputs: value.inputs, queries, files, fingerprints, reads, imports, facts };
}

/** A JSON object of strings, as a record; undefined when anything else. */
function stringRecord(value: unknown): Record<string, string> | undefined {
  if (!isFields(value)) return undefined;
  const record: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item !== "string") return undefined;
    record[key] = item;
  }
  return record;
}

function parseOutcome(value: unknown): ReadOutcome | undefined {
  if (!isFields(value)) return undefined;
  const { kind } = value;
  if (kind === "decided" || kind === "irrelevant") return { kind };
  if (kind === "handed-on" && typeof value.to === "string") return { kind, to: value.to };
  if (kind === "unchecked" && typeof value.reason === "string") {
    return { kind, reason: value.reason };
  }
  return undefined;
}

function parseMark(value: unknown): RuleMark | undefined {
  if (!isFields(value) || typeof value.ref !== "string" || typeof value.trait !== "string") {
    return undefined;
  }
  const outcome = parseOutcome(value.outcome);
  return outcome && { ref: value.ref, trait: value.trait, outcome };
}

/** A result's marks: absent stays absent; anything that is not a list of marks is undefined. */
function parseMarks(value: unknown): { marks?: readonly RuleMark[] } | undefined {
  if (value === undefined) return {};
  const marks = parseList(value, parseMark);
  return marks && { marks };
}

/** A JSON list of strings; undefined when it is anything else. */
function parseStrings(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const found: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") return undefined;
    found.push(item);
  }
  return found;
}

const SIDES: readonly FactSide[] = ["throws", "rejects"];

/** A `facts` line a finding needs (`FactNeed`); undefined when it has another shape. */
function parseNeed(value: unknown): FactNeed | undefined {
  if (!isFields(value)) return undefined;
  const { module, name, version } = value;
  const states = parseStrings(value.states);
  if (typeof module !== "string" || typeof name !== "string" || states === undefined) {
    return undefined;
  }
  if (version !== undefined && typeof version !== "string") return undefined;
  const sides = SIDES.filter((side) => states.includes(side));
  if (sides.length !== states.length) return undefined;
  return { module, name, ...(version === undefined ? {} : { version }), states: sides };
}

/** A call no `facts` key can name (`UnnamedFact`); undefined when it has another shape. */
function parseUnnamed(value: unknown): UnnamedFact | undefined {
  if (!isFields(value)) return undefined;
  const { name, reason } = value;
  return typeof name === "string" && typeof reason === "string" ? { name, reason } : undefined;
}

/** A place judged leaving out unstated package calls (`UnstatedPlace`); undefined for another shape. */
function parseUnstated(value: unknown): UnstatedPlace | undefined {
  if (!isFields(value) || typeof value.ruleId !== "string") return undefined;
  const location = parseLocation(value.location);
  const needs = value.needs === undefined ? undefined : parseList(value.needs, parseNeed);
  const unnamed = value.unnamed === undefined ? undefined : parseList(value.unnamed, parseUnnamed);
  if (
    location === undefined ||
    (value.needs !== undefined && needs === undefined) ||
    (value.unnamed !== undefined && unnamed === undefined)
  ) {
    return undefined;
  }
  return {
    ruleId: value.ruleId,
    location,
    ...(needs === undefined ? {} : { needs }),
    ...(unnamed === undefined ? {} : { unnamed }),
  };
}

export function parseFinding(value: unknown): Finding | undefined {
  if (!isFields(value)) return undefined;
  const { kind, ruleId, message, hint } = value;
  const location = parseLocation(value.location);
  if (
    typeof ruleId !== "string" ||
    typeof message !== "string" ||
    typeof hint !== "string" ||
    location === undefined
  ) {
    return undefined;
  }
  if (kind === "failure") return { kind, ruleId, message, hint, location };
  const guarantees = parseStrings(value.guarantees);
  if (value.guarantees !== undefined && guarantees === undefined) return undefined;
  if (kind === "unknown") {
    const needs = value.needs === undefined ? undefined : parseList(value.needs, parseNeed);
    if (value.needs !== undefined && needs === undefined) return undefined;
    const unnamed =
      value.unnamed === undefined ? undefined : parseList(value.unnamed, parseUnnamed);
    if (value.unnamed !== undefined && unnamed === undefined) return undefined;
    return {
      kind,
      ruleId,
      message,
      hint,
      location,
      ...(value.listed === true ? { listed: true as const } : {}),
      ...(guarantees === undefined ? {} : { guarantees }),
      ...(needs === undefined ? {} : { needs }),
      ...(unnamed === undefined ? {} : { unnamed }),
    };
  }
  if (kind !== "problem" || !isSeverity(value.severity)) return undefined;
  const related = parseList(value.related, parseRelated);
  const fixes = parseList(value.fixes, parseFix);
  if (related === undefined || fixes === undefined) return undefined;
  const { findingKind } = value;
  if (findingKind !== undefined && typeof findingKind !== "string") return undefined;
  const about = value.about === undefined ? undefined : parseLocation(value.about);
  if (value.about !== undefined && about === undefined) return undefined;
  const { evidence } = value;
  if (evidence !== undefined && !isJson(evidence)) return undefined;
  return {
    kind,
    ruleId,
    severity: value.severity,
    message,
    hint,
    location,
    related,
    fixes,
    ...(findingKind === undefined ? {} : { findingKind }),
    ...(about === undefined ? {} : { about }),
    ...(value.against === true ? { against: true as const } : {}),
    ...(guarantees === undefined ? {} : { guarantees }),
    ...(evidence === undefined ? {} : { evidence }),
  };
}

/** One file's results as `fileSnapshot` wrote them; undefined when anything has another shape. */
export function parseFileEntry(entry: unknown): FileEntry | undefined {
  if (!isFields(entry) || typeof entry.fingerprint !== "string" || !isFields(entry.rules)) {
    return undefined;
  }
  const reads = stringRecord(entry.reads);
  if (reads === undefined) return undefined;
  const rules = new Map<string, RuleResult>();
  for (const [key, result] of Object.entries(entry.rules)) {
    if (!isFields(result)) return undefined;
    const findings = parseList(result.findings, parseFinding);
    if (findings === undefined) return undefined;
    const { summary, hash } = result;
    const marks = parseMarks(result.marks);
    if (marks === undefined) return undefined;
    if (summary === undefined && hash === undefined) {
      rules.set(key, { findings, ...marks });
    } else if (typeof summary === "string" && typeof hash === "string") {
      rules.set(key, { findings, summary: summaryFromText(summary, hash), ...marks });
    } else {
      return undefined;
    }
  }
  return { fingerprint: entry.fingerprint, rules, reads: new Map(Object.entries(reads)) };
}

/**
 * A cache read back from JSON. Anything that does not have the expected shape, or another format,
 * is an empty cache: a broken cache costs a cold run, never findings (workspace C35).
 */
export function parseSnapshot(value: unknown): ResultCache {
  const cache = emptyCache();
  if (!isFields(value) || value.format !== CACHE_FORMAT) return cache;
  const { files, projects, programs, verdicts, analyses, run, used } = value;
  if (!isFields(files) || !isFields(projects) || !isFields(programs)) return cache;
  if (typeof run !== "number" || !Number.isSafeInteger(run) || !isFields(used)) return cache;
  for (const [key, last] of Object.entries(used)) {
    if (typeof last !== "number") return emptyCache();
    cache.used.set(key, last);
  }
  // A new run: what it uses is stamped with this number, what it does not keeps the older one.
  cache.run = run + 1;
  if (analyses !== undefined && !isFields(analyses)) return cache;
  for (const [key, entry] of Object.entries(analyses ?? {})) {
    if (!isFields(entry)) return emptyCache();
    const { inputs, fingerprint } = entry;
    if (typeof inputs !== "string" || typeof fingerprint !== "string") return emptyCache();
    cache.analyses.set(key, { inputs, fingerprint });
  }
  if (verdicts !== undefined && !isFields(verdicts)) return cache;
  for (const [key, verdict] of Object.entries(verdicts ?? {})) {
    if (verdict === null) cache.verdicts.set(key, { kind: "compiles" });
    else if (typeof verdict === "string")
      cache.verdicts.set(key, { kind: "breaks", error: verdict });
    else return emptyCache();
  }
  for (const [tsconfig, record] of Object.entries(programs)) {
    const parsed = parseProgramRecord(record);
    if (parsed === undefined) return emptyCache();
    cache.programs.set(tsconfig, parsed);
  }
  for (const [file, entry] of Object.entries(files)) {
    const parsed = parseFileEntry(entry);
    if (parsed === undefined) return emptyCache();
    cache.files.set(file, parsed);
  }
  for (const [key, entry] of Object.entries(projects)) {
    if (!isFields(entry) || typeof entry.inputs !== "string") return emptyCache();
    const findings = parseList(entry.findings, parseFinding);
    const marks = parseMarks(entry.marks);
    const unstated =
      entry.unstated === undefined ? undefined : parseList(entry.unstated, parseUnstated);
    if (findings === undefined || marks === undefined) return emptyCache();
    if (entry.unstated !== undefined && unstated === undefined) return emptyCache();
    // The summaries are rebuilt from the file entries when the rule runs.
    cache.projects.set(key, {
      inputs: entry.inputs,
      findings,
      ...(unstated === undefined ? {} : { unstated }),
      ...marks,
    });
  }
  return cache;
}
