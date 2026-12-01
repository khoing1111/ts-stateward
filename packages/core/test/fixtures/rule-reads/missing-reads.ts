import type { OptionSpecs, ProjectRule } from "../../../src/index.js";
import { meta, type Sizes } from "./common.js";

export const missing: ProjectRule<string, OptionSpecs, string, { "m/sizes": Sizes }> = {
  kind: "project",
  meta,
  summarize: () => "s",
  check: () => undefined,
};
