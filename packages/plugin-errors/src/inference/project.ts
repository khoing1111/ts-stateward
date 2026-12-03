import type { AnalysisContext } from "@stateward/core";
import { packageResolver, quietCalls } from "./packages.js";
import { summarizeThrows } from "./summarize.js";
import type { ThrowsSummary } from "./summary.js";

/**
 * `summarizeThrows` with the facts of the packages the file calls (packages.ts): the file side
 * of the `errors/throws` analysis, whose summaries the pack's rules read (`analysisSummaries`).
 */
export function summarizeWithPackages(ctx: AnalysisContext): ThrowsSummary {
  const quiet = quietCalls(ctx);
  return summarizeThrows(ctx, quiet.test, packageResolver(ctx));
}
