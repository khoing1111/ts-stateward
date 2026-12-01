import { matchesName } from "@stateward/core";

/**
 * An entry of the `stableHooks` option: a hook (a name or a glob) whose every returned value
 * keeps its identity (`"use*Store"`), or only one member of its result: a property
 * (`"use*Query.refetch"`) or an index (`"use*Mutation[0]"`, the first element of the array it
 * returns).
 */
export type StableHook = { readonly hook: string; readonly member: string | null };

const MEMBER = /^(.+?)(?:\.([A-Za-z_$][\w$]*)|\[(\d+)\])$/;

export function parseStableHook(entry: string): StableHook {
  const found = MEMBER.exec(entry);
  const hook = found?.[1];
  const member = found?.[2] ?? found?.[3];
  return hook === undefined || member === undefined
    ? { hook: entry, member: null }
    : { hook, member };
}

/** The entries whose every value keeps its identity: the ones that name no member. */
export function wholeStableHooks(entries: readonly string[]): string[] {
  return entries.filter((entry) => parseStableHook(entry).member === null);
}

/**
 * Whether a value read at `path` of the result of hook `name` (`[]` for the whole result,
 * `["refetch"]` for `const { refetch } = useItemsQuery()`) keeps its identity by `entries`.
 */
export function stableByHooks(
  name: string,
  path: readonly string[],
  entries: readonly string[],
): boolean {
  return entries.some((entry) => {
    const { hook, member } = parseStableHook(entry);
    if (!matchesName(name, [hook])) return false;
    return member === null || path[0] === member;
  });
}
