import { codeOnOneLine } from "@stateward/core";
/** A headline is at most this long. */
export const HEADLINE_MAX = 100;
/** The first line of a fix is at most this long. */
export const HINT_MAX = 140;

/** The text as it is, or its first `max - 1` characters and `…` when it is longer than `max`. */
export function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}…`;
}

/**
 * The text as it is, or `…` and its last `max - 1` characters when it is longer than `max`: for a
 * called function, whose name is at the end (`…delete().from` of a long chain).
 */
export function shortenStart(text: string, max: number): string {
  if (text.length <= max) return text;
  return `…${text.slice(text.length - (max - 1))}`;
}

/**
 * Builds a message whose inserted names are shown whole, on one line: a developer's name is never
 * cut. A headline that is longer than the limit because of its names is allowed to be.
 * `build` applies the given `cut` to every name it inserts.
 */
export function fitted(build: (cut: (text: string) => string) => string): string {
  return build(codeOnOneLine);
}

/** The names that a list shows, at most this many; the rest are counted. */
const MAX_LISTED = 3;

/**
 * `` `A` ``, `` `A` and `B` ``, `` `A`, `B` and `C` ``, or the first three and `and N more`. Each
 * name is passed through `cut` and put in backticks.
 */
export function codeList(names: readonly string[], cut: (text: string) => string): string {
  const shown = names.slice(0, MAX_LISTED).map((name) => `\`${cut(name)}\``);
  const hidden = names.length - shown.length;
  if (hidden > 0) return `${shown.join(", ")} and ${String(hidden)} more`;
  const last = shown.at(-1);
  if (last === undefined || shown.length === 1) return last ?? "";
  return `${shown.slice(0, -1).join(", ")} and ${last}`;
}

/** A fix line followed by a code example, each example line indented by 4 spaces. */
export function withExample(line: string, example: readonly string[]): string {
  return [line, ...example.map((text) => `    ${text}`)].join("\n");
}

/** One way to fix a finding: what to do, in lowercase, and the code that does it when it can be shown. */
export type Way = { readonly text: string; readonly example?: readonly string[] };

/**
 * A fix hint of several ways (`one of`, a `- ` line each, every one after the first starting with
 * `or`), or the one way as a first line with its example.
 */
export function waysHint(ways: readonly Way[]): string {
  const [only] = ways;
  if (ways.length === 1 && only !== undefined) {
    return only.example === undefined ? only.text : withExample(`${only.text}:`, only.example);
  }
  return [
    "one of",
    ...ways.flatMap((way, index) => [
      `- ${index === 0 ? "" : "or "}${way.text}${way.example === undefined ? "" : ":"}`,
      ...(way.example ?? []).map((line) => `    ${line}`),
    ]),
  ].join("\n");
}
