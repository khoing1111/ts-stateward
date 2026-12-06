/** Where a config file writes a key, for a message that says which line to change. */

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
