import { codeOnOneLine } from "@stateward/core";

/** Longest path shown in a headline; a longer one is cut from the left. */
export const MAX_SHOWN = 40;

/** A headline is at most this long. */
export const MAX_HEADLINE = 100;
/** The first line of a fix is at most this long. */
export const MAX_HINT = 140;

/** On one line, and at most `max` characters: a longer text keeps `max - 1` and ends in `…`. */
export function shorten(text: string, max: number = Number.POSITIVE_INFINITY): string {
  const oneLine = codeOnOneLine(text);
  return oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine;
}

/** A path cut from the left, so the file name stays: `…/theme.ts`. */
export function shortenPath(file: string, max: number = MAX_SHOWN): string {
  return file.length > max ? `…${file.slice(file.length - (max - 1))}` : file;
}

/** The ways `fitted` cuts a name or a path that is too long for the line. */
export type Cut = { name: (text: string) => string; path: (text: string) => string };

/**
 * A message whose inserted names are shown whole, on one line: a developer's name is never cut.
 * Paths keep their file name (`…/theme.ts`). A headline that is longer than the limit because of
 * its names is allowed to be.
 */
export function fitted(build: (cut: Cut) => string): string {
  return build({
    name: (inserted) => shorten(inserted),
    path: (inserted) => shortenPath(inserted),
  });
}

/** The first letter in upper case: `theme` is `Theme`. */
export function capitalized(text: string): string {
  return text.slice(0, 1).toUpperCase() + text.slice(1);
}

/** Whether `file` matches the glob: `*` is any run of characters but `/`, `**` any run, `?` one. */
export function matchesGlob(glob: string, file: string): boolean {
  let pattern = "";
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob.charAt(index);
    if (char === "*") {
      if (glob.charAt(index + 1) === "*") {
        index += 1;
        if (glob.charAt(index + 1) === "/") {
          index += 1;
          pattern += "(?:.*/)?";
        } else pattern += ".*";
      } else pattern += "[^/]*";
    } else if (char === "?") pattern += "[^/]";
    else pattern += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${pattern}$`).test(file);
}

/** What to write instead of passing an owned value to a function that keeps it. */
export const KEPT_FIX = "pass a copy, or make the change in its owner";

/**
 * A place not checked as a guarantee lists it: what it is, then what to write instead, from its
 * hint (the first way, when it lists several).
 */
export function withFix(what: string, hint: string): string {
  const lines = hint.split("\n");
  const way = lines.find((line) => line.startsWith("- "))?.slice(2) ?? lines[0] ?? "";
  return way === "" ? what : `${what}: ${way}`;
}
