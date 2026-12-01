import type { OptionSpecs, ProjectRule } from "../../../src/index.js";
import { meta, type Names, type Sizes } from "./common.js";

export const partial: ProjectRule<
  string,
  OptionSpecs,
  string,
  { "m/sizes": Sizes; "m/names": Names }
> = {
  kind: "project",
  meta,
  reads: ["m/sizes"],
  summarize: () => "s",
  check: () => undefined,
};
