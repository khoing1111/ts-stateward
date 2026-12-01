import { fetchIt, parse } from "declared-lib";
import { LibError, load } from "inferred-lib";
import { go, later } from "config-lib";
// The package ships no types: `untyped.d.ts` declares the module without them, so `send` is `any`.
import { send } from "untyped-lib";

export function useDeclared(): string {
  return parse("x");
}

export async function useDeclaredAsync(): Promise<string> {
  return fetchIt();
}

export function useInferred(): unknown {
  return load("x");
}

export function useUntyped(): unknown {
  return send();
}

export function useConfig(): void {
  go();
}

export async function useConfigAsync(): Promise<void> {
  await later();
}

/**
 * `load`'s code throws `LibError`, but nothing states it: the tag is not checked.
 * @throws {LibError} when the text is empty
 */
export function parseTagged(text: string): unknown {
  return load(text);
}

export function handles(): void {
  try {
    load("x");
    go();
  } catch (e) {
    if (e instanceof LibError) {
      console.log("lib");
    }
  }
}

declare const external: { run(): void };

export function useMixed(): unknown {
  external.run();
  return load("a");
}
