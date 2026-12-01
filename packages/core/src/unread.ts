/**
 * What a rule could not read, as a typed result: an unknown version, a
 * follow that runs out of depth, a name that does not resolve. An `Unread` becomes a "not checked"
 * finding with its reason (`unreadFinding`), never a pass and never a default guess.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import semver from "semver";
import type { Location } from "./types.js";

/**
 * Something a rule could not read: why, after "not checked: … : " (`the typeorm version is not
 * known`), and optionally what would let it be read and the place where reading stopped.
 */
export type Unread = {
  readonly kind: "unread";
  readonly reason: string;
  /** What would let it be read: the hint of the "not checked" finding. */
  readonly hint?: string;
  /** Where reading stopped, when that is not where the finding is reported. */
  readonly location?: Location;
};

/** An `Unread` with its reason, and a hint and place when given. */
export function unread(
  reason: string,
  more: { readonly hint?: string; readonly location?: Location } = {},
): Unread {
  return {
    kind: "unread",
    reason,
    ...(more.hint === undefined ? {} : { hint: more.hint }),
    ...(more.location === undefined ? {} : { location: more.location }),
  };
}

/**
 * The standard "not checked" finding of an `Unread`: `not checked: <what>: <reason>`, with the
 * `Unread`'s own hint when it has one, else `hint`. Give it to `FileContext.unknown` with the node,
 * or to `ProjectContext.unknown` with the location.
 */
export function unreadFinding(
  found: Unread,
  input: { readonly what: string; readonly hint: string },
): { readonly message: string; readonly hint: string } {
  return { message: `not checked: ${input.what}: ${found.reason}`, hint: found.hint ?? input.hint };
}

/** One step of `followBounded`: the answer, the next thing to follow, or what stopped it. */
export type FollowStep<T, R> =
  | { readonly kind: "done"; readonly value: R }
  | { readonly kind: "next"; readonly next: T }
  | Unread;

/** What `followBounded` ends with: the answer, or why there is none. */
export type Followed<R> = { readonly kind: "done"; readonly value: R } | Unread;

/**
 * Follows `step` from `start` (a call to its callee, a class to its base) up to `limit` steps. A
 * follow that runs out of depth is `Unread` ("stateward follows calls up to N levels"), and one
 * that comes back to a place it already followed is `Unread` too: neither is a pass or a guess.
 * `key` says when two places are the same one (by default, the same value); `noun` names what is
 * followed in the reason ("calls", "base classes"); `location` is where the follow started.
 */
export function followBounded<T, R>(
  start: T,
  step: (at: T, depth: number) => FollowStep<T, R>,
  options: {
    readonly limit: number;
    readonly noun?: string;
    readonly location?: Location;
    readonly key?: (at: T) => unknown;
  },
): Followed<R> {
  const noun = options.noun ?? "calls";
  const keyOf = options.key ?? ((at: T): unknown => at);
  const place = options.location === undefined ? {} : { location: options.location };
  const seen = new Set<unknown>([keyOf(start)]);
  let at = start;
  for (let depth = 0; depth < options.limit; depth++) {
    const next = step(at, depth);
    if (next.kind !== "next") return next;
    const key = keyOf(next.next);
    if (seen.has(key)) return unread(`the ${noun} lead back to a place already followed`, place);
    seen.add(key);
    at = next.next;
  }
  const levels = options.limit === 1 ? "1 level" : `${String(options.limit)} levels`;
  return unread(`stateward follows ${noun} up to ${levels}`, {
    hint: "state the type or the value nearer to where it is used",
    ...place,
  });
}

// ---- package versions ------------------------------------------------------------------------

/**
 * What stateward knows of the version of a package a file's project runs: the exact version (from
 * the installed copy or the lockfile, either allowed by the declared range), the range
 * package.json declares when nothing more says, or why it is not known. Ask it a question with
 * `versionSatisfies`; it never stands for a guessed version.
 */
export type PackageVersionRead =
  | {
      readonly kind: "exact";
      readonly name: string;
      /** The version, as semver writes it: `0.3.20`, `0.3.0-beta.2`. */
      readonly version: string;
      readonly from: "installed" | "lockfile";
    }
  | {
      readonly kind: "range";
      readonly name: string;
      /** The range package.json declares: `^0.3.0`, `>=0.2 <0.4` (after `workspace:` or an alias). */
      readonly range: string;
    }
  | Unread;

/** The full version at the start of a text: `10.3.1` of `10.3.1(rxjs@7.8.1)` (pnpm), `0.3.20_pg@8`. */
function versionIn(text: string): string | undefined {
  // An alias's entry names its package first (`@acme/fork@0.3.21`); a version starts with a digit.
  const bare = text.trim().replace(/^(?!v?\d).*?.@(?=v?\d)/, "");
  const found = /^v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/.exec(bare)?.[1];
  return found === undefined ? undefined : (semver.valid(found) ?? undefined);
}

/**
 * The range a package.json entry declares, one semver reads, also after `workspace:` or as an
 * `npm:<name>@<range>` alias. Undefined for a tag, a URL, a path, `catalog:` or a bare
 * `workspace:^`: what such an entry allows is not read.
 */
function rangeIn(text: string): string | undefined {
  let given = text.trim();
  if (given.startsWith("workspace:")) given = given.slice("workspace:".length);
  else if (given.startsWith("npm:")) {
    const at = given.lastIndexOf("@");
    if (at <= "npm:".length) return undefined;
    given = given.slice(at + 1);
  }
  if (given === "^" || given === "~") return undefined;
  return semver.validRange(given) === null ? undefined : given;
}

/**
 * Whether the version a read gives satisfies `query` (`"<0.3.0"`, `">=2.0.6"`), by semver's rules.
 * For a range it answers only when every version the range allows agrees (`^0.2.0` is `<0.3.0`;
 * `^0.3.0` is not `>=0.3.27` for all its versions, so it is `Unread`). An `Unread` read is
 * passed on.
 */
export function versionSatisfies(read: PackageVersionRead, query: string): boolean | Unread {
  if (read.kind === "unread") return read;
  if (read.kind === "exact") return semver.satisfies(read.version, query);
  if (semver.subset(read.range, query)) return true;
  if (!semver.intersects(read.range, query)) return false;
  return unread(`package.json allows \`${read.name}@${read.range}\`, which spans \`${query}\``, {
    hint: `install \`${read.name}\`, so the version it runs is known`,
  });
}

/**
 * The major version a read gives: the exact version's, or the one major every version of the
 * range has (`^10.4.22` is 10). `Unread` when the range spans majors (`>=9`).
 */
export function versionMajor(read: PackageVersionRead): number | Unread {
  if (read.kind === "unread") return read;
  if (read.kind === "exact") return semver.major(read.version);
  const lowest = semver.minVersion(read.range);
  if (lowest !== null && semver.subset(read.range, `${String(lowest.major)}.x`)) {
    return lowest.major;
  }
  return unread(`package.json allows \`${read.name}@${read.range}\`, which spans majors`, {
    hint: `install \`${read.name}\`, so the version it runs is known`,
  });
}

function readText(file: string): string | undefined {
  try {
    return readFileSync(file, "utf8");
  } catch {
    // A file that cannot be read gives no version; the next place is tried.
    return undefined;
  }
}

function parseJson(text: string | undefined): unknown {
  if (text === undefined) return undefined;
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    // As above: a broken file gives no version.
    return undefined;
  }
}

function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null && key in value
    ? Reflect.get(value, key)
    : undefined;
}

function stringField(value: unknown, key: string): string | undefined {
  const found = field(value, key);
  return typeof found === "string" ? found : undefined;
}

function declaredRange(manifest: unknown, name: string): string | undefined {
  for (const group of ["dependencies", "devDependencies", "peerDependencies"]) {
    const range = stringField(field(manifest, group), name);
    if (range !== undefined) return range;
  }
  return undefined;
}

/** A lockfile as read once at a stamp: its text, its JSON for npm, and the answers given from it. */
type Lockfile = {
  readonly stamp: string;
  readonly text: string | undefined;
  json: unknown;
  parsed: boolean;
  readonly answers: Map<string, LockedEntry | undefined>;
};

/** Each lockfile, by path: a lockfile is large, so it is read and parsed once per stamp. */
const lockfiles = new Map<string, Lockfile>();

function lockfileAt(file: string): Lockfile | undefined {
  let stamp: string;
  try {
    const stats = statSync(file);
    stamp = `${String(stats.size)}:${String(stats.mtimeMs)}`;
  } catch {
    return undefined;
  }
  const known = lockfiles.get(file);
  if (known?.stamp === stamp) return known;
  const made: Lockfile = {
    stamp,
    text: readText(file),
    json: undefined,
    parsed: false,
    answers: new Map(),
  };
  lockfiles.set(file, made);
  return made;
}

/**
 * A version a lockfile gives: `own` when the entry is the project's (its importer, its folder, or
 * the entry of its exact range), not one that may be another project's.
 */
type LockedEntry = { readonly version: string; readonly own: boolean };

/** `package-lock.json` (npm 7 and later, then npm 6): the version installed for `project`. */
function npmLocked(json: unknown, project: string, name: string): LockedEntry | undefined {
  const packages = field(json, "packages");
  const nested =
    project === ""
      ? undefined
      : stringField(field(packages, `${project}/node_modules/${name}`), "version");
  if (nested !== undefined) return { version: nested, own: true };
  const hoisted =
    stringField(field(packages, `node_modules/${name}`), "version") ??
    stringField(field(field(json, "dependencies"), name), "version");
  return hoisted === undefined ? undefined : { version: hoisted, own: project === "" };
}

/** A YAML key as pnpm writes it, quoted or not. */
function yamlKey(line: string): string {
  const key = line.trim().replace(/:\s*.*$/, "");
  return key.replace(/^['"]|['"]$/g, "");
}

/**
 * `pnpm-lock.yaml`: the version `importers.<project>` resolves `name` to (pnpm 6 and later), or
 * the top-level `dependencies` (a single-project lockfile of pnpm 5).
 */
function pnpmLocked(text: string, project: string, name: string): LockedEntry | undefined {
  const importers = /^importers:/m.test(text);
  const importer = project === "" ? "." : project;
  // Where the dependency groups sit: under the project's importer, or at the top (pnpm 5).
  const base = importers ? 4 : 0;
  let section = "";
  let inProject = !importers;
  let inGroup = false;
  let inEntry = false;
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    const indent = line.length - line.trimStart().length;
    if (indent === 0) section = yamlKey(line);
    if (importers && (section !== "importers" || indent === 0)) {
      inProject = false;
      continue;
    }
    if (importers && indent === 2) {
      inProject = yamlKey(line) === importer;
      continue;
    }
    if (!inProject) continue;
    if (indent === base) {
      inGroup = /^(dev|optional)?[dD]ependencies:/.test(trimmed);
      inEntry = false;
      continue;
    }
    if (!inGroup) continue;
    if (indent === base + 2) {
      inEntry = yamlKey(line) === name;
      const inline = /:\s*['"]?(\d[^'"\s(]*)/.exec(trimmed);
      if (inEntry && inline?.[1] !== undefined) return { version: inline[1], own: true };
      continue;
    }
    if (inEntry && indent === base + 4 && trimmed.startsWith("version:")) {
      const version = trimmed
        .slice("version:".length)
        .trim()
        .replace(/^['"]|['"]$/g, "");
      return { version, own: true };
    }
  }
  return undefined;
}

/** `yarn.lock` (classic and berry): the version of the entry of the declared range. */
function yarnLocked(text: string, name: string, range: string): LockedEntry | undefined {
  const found = new Set<string>();
  let matches = false;
  for (const line of text.split(/\r?\n/)) {
    if (line.length > 0 && !line.startsWith(" ") && !line.startsWith("#")) {
      const keys = line
        .replace(/:\s*$/, "")
        .split(",")
        .map((key) => key.trim().replace(/^"|"$/g, ""));
      matches = keys.some((key) => {
        // `typeorm@^0.3.0`, `typeorm@npm:^0.3.0` (berry), `typeorm@npm:@acme/fork@^0.3.0` (alias).
        const at = key.indexOf("@", 1);
        if (at <= 0 || key.slice(0, at) !== name) return false;
        const given = key.slice(at + 1);
        // Berry writes a `patch:` entry with its locator after `::`.
        return given === range || given === `npm:${range}` || given.startsWith(`${range}::`);
      });
      continue;
    }
    const version = /^\s+version:?\s+"?([^"\s]+)"?/.exec(line)?.[1];
    if (matches && version !== undefined) {
      found.add(version);
      matches = false;
    }
  }
  const [only] = found;
  return found.size === 1 && only !== undefined ? { version: only, own: true } : undefined;
}

/** The version a lockfile in `dir` gives `name` for the project in `projectDir`, if one does. */
function lockedIn(
  dir: string,
  projectDir: string,
  name: string,
  range: string,
): LockedEntry | undefined {
  const project = path.relative(dir, projectDir).replaceAll("\\", "/");
  const readers: readonly [string, (lock: Lockfile) => LockedEntry | undefined][] = [
    [
      "package-lock.json",
      (lock) => {
        if (!lock.parsed) {
          lock.json = parseJson(lock.text);
          lock.parsed = true;
        }
        return npmLocked(lock.json, project, name);
      },
    ],
    [
      "pnpm-lock.yaml",
      (lock) => (lock.text === undefined ? undefined : pnpmLocked(lock.text, project, name)),
    ],
    [
      "yarn.lock",
      (lock) => (lock.text === undefined ? undefined : yarnLocked(lock.text, name, range)),
    ],
  ];
  for (const [base, read] of readers) {
    const file = path.join(dir, base);
    if (!existsSync(file)) continue;
    const lock = lockfileAt(file);
    if (lock === undefined) continue;
    const key = `${project}\u0000${name}\u0000${range}`;
    if (!lock.answers.has(key)) lock.answers.set(key, read(lock));
    const found = lock.answers.get(key);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Whether `dir` is `parent` or inside it. */
function isWithin(dir: string, parent: string): boolean {
  const relative = path.relative(parent, dir);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

/**
 * The version of package `name` that a file's project runs. The project is the nearest folder
 * whose package.json declares `name`; its range is read as semver reads it (also after
 * `workspace:` and as an `npm:` alias).
 *
 * In order: a copy installed in the project's own folders (the version Node loads); a copy
 * installed above it (a workspace's hoisted copy) that the range allows; a lockfile entry
 * (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, at the project or above) that is the
 * project's own or that the range allows. Each gives the exact version. Else the declared range
 * itself. A copy or entry the range does not allow, with nothing that it allows, is `Unread`:
 * which version runs is not known. So is a project that declares nothing readable.
 */
/**
 * What package.json declares, as the reason names it: `the version package.json asks for (1.0.219)`
 * for one exact version, `a version package.json allows (^0.3.17)` for a range.
 */
function askedFor(declared: string): string {
  return semver.valid(declared.trim()) === null
    ? `a version package.json allows (${declared})`
    : `the version package.json asks for (${declared.trim()})`;
}

export function packageVersionOf(ctx: { readonly file: string }, name: string): PackageVersionRead {
  const notKnown = unread(`the ${name} version is not known`, {
    hint: `install \`${name}\`, or declare its version in package.json`,
  });
  // The project: the nearest package.json that declares the package.
  let projectDir: string | undefined;
  let rangeText: string | undefined;
  for (let dir = path.dirname(ctx.file); ; dir = path.dirname(dir)) {
    const manifest = path.join(dir, "package.json");
    if (existsSync(manifest)) {
      rangeText = declaredRange(parseJson(readText(manifest)), name);
      if (rangeText !== undefined) {
        projectDir = dir;
        break;
      }
    }
    if (path.dirname(dir) === dir) break;
  }
  const range = rangeText === undefined ? undefined : rangeIn(rangeText);
  let rejected: string | undefined;
  for (let dir = path.dirname(ctx.file); ; dir = path.dirname(dir)) {
    const installedFile = path.join(dir, "node_modules", ...name.split("/"), "package.json");
    if (existsSync(installedFile)) {
      const text = stringField(parseJson(readText(installedFile)), "version");
      const installed = text === undefined ? undefined : versionIn(text);
      // Not declared: the copy Node finds is the one that runs.
      const own = projectDir === undefined || isWithin(dir, projectDir);
      if (
        installed !== undefined &&
        (range === undefined ? own : semver.satisfies(installed, range))
      ) {
        return { kind: "exact", name, version: installed, from: "installed" };
      }
      if (installed !== undefined && own) {
        // The project's own copy is what Node loads, and the declared range does not allow it.
        return unread(
          `the installed copy of ${name} (${installed}) is not ${askedFor(rangeText ?? "")}, so the project's version is not known`,
          { hint: `install \`${name}\` again, so the installed copy matches package.json` },
        );
      }
      rejected ??= installed;
    }
    if (path.dirname(dir) === dir) break;
  }
  if (projectDir === undefined || rangeText === undefined) return notKnown;
  for (let dir = projectDir; ; dir = path.dirname(dir)) {
    const entry = lockedIn(dir, projectDir, name, rangeText);
    const locked = entry === undefined ? undefined : versionIn(entry.version);
    if (entry !== undefined && locked !== undefined) {
      if (range === undefined ? entry.own : semver.satisfies(locked, range)) {
        return { kind: "exact", name, version: locked, from: "lockfile" };
      }
      rejected ??= locked;
    }
    if (path.dirname(dir) === dir) break;
  }
  if (rejected !== undefined) {
    return unread(
      `the copy of ${name} installed or locked for the project (${rejected}) is not ${askedFor(rangeText)}, so the project's version is not known`,
      { hint: `install \`${name}\` for this project, so its copy matches package.json` },
    );
  }
  return range === undefined ? notKnown : { kind: "range", name, range };
}
