// What the four input rules on DTO classes share: the route model, read once per check by each.
import type { ProjectContext } from "@stateward/core";
import type { FileModel } from "./model.js";
import { buildModel } from "./received.js";
import { inputFindings } from "./validators.js";
import type { InputRule } from "./validators.js";

/** Reports `rule`'s findings and the places it could not read. */
export function checkInput(
  rule: InputRule,
  summaries: ReadonlyMap<string, FileModel>,
  ctx: ProjectContext,
): void {
  const result = inputFindings(buildModel(summaries));
  for (const finding of result.findings) {
    if (finding.rule !== rule) continue;
    ctx.report(finding.info ? { ...finding.problem, severity: "info" } : finding.problem);
  }
  for (const unknown of result.unknowns) {
    if (unknown.rule === rule) ctx.unknown(unknown.unread);
  }
}
