/**
 * Rule ids a release renamed, so that a rule's name says what is wrong. The old id keeps working:
 * a config, an ignore comment, the rollout file and the baseline that still use one are read under
 * the new id, with a warning that says what to rename. A rule a release removed is skipped the same
 * way, with a warning that says to delete it. Each pack declares its own (`Plugin.renamed`,
 * `Plugin.removed`): core keeps no rule id of a pack.
 */
import type { Plugin } from "./types.js";

/** Old rule ids to the ids the rules have now, from the loaded packs. */
export type Renames = ReadonlyMap<string, string>;

/** The renamed rule ids the packs declare (`Plugin.renamed`), in plugin order; the first wins. */
export function renamesOf(plugins: readonly Plugin[]): Renames {
  const found = new Map<string, string>();
  for (const plugin of plugins) {
    for (const [before, now] of Object.entries(plugin.renamed ?? {})) {
      if (!found.has(before)) found.set(before, now);
    }
  }
  return found;
}

/** The id a renamed rule has now, or undefined when `ruleId` was not renamed. */
export function renamedRule(renames: Renames, ruleId: string): string | undefined {
  return renames.get(ruleId);
}

/** Rule ids a release removed, with their add-ons of the same id (`Plugin.removed`), from the loaded packs. */
export function removedOf(plugins: readonly Plugin[]): ReadonlySet<string> {
  return new Set(plugins.flatMap((plugin) => plugin.removed ?? []));
}

/** What a config that names a removed rule or add-on is told: the entry has no effect; delete it. */
export function removedNotice(id: string, where: string): string {
  return `\`${id}\` was removed from stateward and has no effect; delete it from ${where}`;
}

/** What a config that names an old id is told: `a` is now `b`; rename it in `where`. */
export function renameNotice(before: string, now: string, where: string): string {
  return `\`${before}\` is now \`${now}\`; rename it in ${where}`;
}

/**
 * What a config that names an old id is told when the rule moved to a pack it does not load
 * (`react/a` is now `react-context/a`): the entry is ignored until the pack is added.
 */
export function movedNotice(before: string, now: string, where: string): string {
  const pack = now.split("/")[0] ?? now;
  return `\`${before}\` is now \`${now}\`, in the ${pack} pack, which the config does not load; add that pack, or remove the line in ${where}`;
}

/** An old rule id written in quotes in a file's text: the id's span, its line, and the new id. */
export type RenamedIdPlace = {
  readonly before: string;
  readonly now: string;
  readonly start: number;
  readonly end: number;
  readonly line: number;
};

/**
 * Every old id a text names as a string (`"records/table-type-too-loose"`), in order: what a
 * config file has to rename, and where. Only whole quoted ids count, so a longer id or a comment
 * that mentions one in other words is left alone.
 */
export function renamedIdsIn(renames: Renames, text: string): RenamedIdPlace[] {
  const places: RenamedIdPlace[] = [];
  const quoted = /(["'`])([^"'`\n]+)\1/g;
  for (const match of text.matchAll(quoted)) {
    const id = match[2];
    const now = id === undefined ? undefined : renames.get(id);
    if (id === undefined || now === undefined) continue;
    const start = match.index + 1;
    const line = text.slice(0, start).split("\n").length;
    places.push({ before: id, now, start, end: start + id.length, line });
  }
  return places;
}

/** The line of the first place a text names `id` in quotes, for a notice that says where it is. */
export function quotedIdLine(text: string, id: string): number | undefined {
  const quoted = /(["'`])([^"'`\n]+)\1/g;
  for (const match of text.matchAll(quoted)) {
    if (match[2] === id) return text.slice(0, match.index + 1).split("\n").length;
  }
  return undefined;
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The 1-based line of `text` where the key `entry` is written after the key `name` (quoted or
 * not): the line of a `facts` entry, `facts: { "@scope/pkg": { JwtGuard: … } }`. Undefined when
 * the text does not write them so.
 */
export function keyLine(text: string, name: string, entry: string): number | undefined {
  const key = (word: string): RegExp =>
    new RegExp(`(?<![\\w$])(["'\`]?)${escaped(word)}\\1\\s*:`, "g");
  const outer = key(name).exec(text);
  if (outer === null) return undefined;
  const inner = key(entry);
  inner.lastIndex = outer.index + outer[0].length;
  const found = inner.exec(text);
  return found === null ? undefined : text.slice(0, found.index + 1).split("\n").length;
}
