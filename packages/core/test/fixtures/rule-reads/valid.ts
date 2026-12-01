import { defineRule } from "../../../src/index.js";
import type { OptionSpecs, ProjectRule } from "../../../src/index.js";
import { meta, type Names, type Sizes } from "./common.js";

type Both = { "m/sizes": Sizes; "m/names": Names };

export const one = defineRule<string, OptionSpecs, string, { "m/sizes": Sizes }>({
  kind: "project",
  meta,
  reads: ["m/sizes"],
  summarize: () => "s",
  check: (_summaries, ctx) => {
    const long: boolean = ctx.analyses["m/sizes"].long;
    void long;
  },
});

export const both: ProjectRule<string, OptionSpecs, string, Both> = {
  kind: "project",
  meta,
  reads: ["m/names", "m/sizes"],
  summarize: () => "s",
  check: () => undefined,
};

// A rule that does not type its analyses may leave `reads` out.
export const plain: ProjectRule = {
  kind: "project",
  meta,
  summarize: () => "s",
  check: () => undefined,
};
