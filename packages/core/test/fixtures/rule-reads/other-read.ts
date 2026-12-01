import type { OptionSpecs, ProjectRule } from "../../../src/index.js";
import { meta, type Sizes } from "./common.js";

export const other: ProjectRule<string, OptionSpecs, string, { "m/sizes": Sizes }> = {
  kind: "project",
  meta,
  reads: ["m/names"],
  summarize: () => "s",
  check: () => undefined,
};
