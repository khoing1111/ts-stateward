import type { RuleMeta } from "../../../src/index.js";

export const meta: RuleMeta = {
  description: "d",
  defaultSeverity: "error",
  tier: "core",
  group: "g",
  explain: "d",
};

export type Sizes = { readonly long: boolean };
export type Names = { readonly names: readonly string[] };
