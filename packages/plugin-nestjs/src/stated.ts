// Where the pack's invariants are stated: they need no statement in the code, so each is listed at
// the app that serves the routes. Pure, shared by the rules that link their findings to them and by
// the guarantees the editor lists.
import type { Location } from "@stateward/core";
import type { FileModel } from "./model.js";
import type { RouteView } from "./received.js";

/**
 * The place the pack's invariants are listed at: the first `NestFactory.create` call of the
 * project (in file order), else the first controller with a route; undefined with no route.
 */
export function invariantAt(
  files: readonly FileModel[],
  routes: readonly RouteView[],
): Location | undefined {
  const [first] = routes;
  if (first === undefined) return undefined;
  return files.flatMap((file) => file.apps)[0]?.location ?? first.controller.location;
}

/** Findings linked to the invariant at `at`, except those that already name their guarantees. */
export function linkedTo<
  P extends { against?: Location[]; severity?: "info" },
  U extends { against?: Location[] },
>(
  found: { problems: readonly P[]; unknowns: readonly U[] },
  at: Location | undefined,
): { problems: P[]; unknowns: U[] } {
  const link = <T extends { against?: Location[] }>(one: T): T =>
    one.against !== undefined || at === undefined ? one : { ...one, against: [at] };
  // An info is a weaker signal: the guarantee lists what it is about as places not checked.
  return {
    problems: found.problems.map((one) => (one.severity === "info" ? one : link(one))),
    unknowns: found.unknowns.map(link),
  };
}
