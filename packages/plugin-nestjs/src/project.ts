// What the rules on the request lifecycle share: each file's model in a stable order, and the
// routes built from them once per check.
import type { ProjectContext } from "@stateward/core";
import type { FileModel } from "./model.js";
import { buildModel } from "./received.js";
import type { Model, Problem, Unknown } from "./received.js";

export type Project = { files: FileModel[]; model: Model };

export function projectOf(summaries: ReadonlyMap<string, FileModel>): Project {
  const files = [...summaries.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, file]) => file);
  return { files, model: buildModel(summaries) };
}

/** Reports problems and places not checked, in order. */
export function reportAll(
  ctx: ProjectContext,
  found: {
    problems: readonly Problem[];
    unknowns: readonly Unknown[];
  },
): void {
  for (const problem of found.problems) ctx.report(problem);
  for (const unknown of found.unknowns) ctx.unknown(unknown);
}
