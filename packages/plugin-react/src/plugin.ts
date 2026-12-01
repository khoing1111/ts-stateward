import { definePlugin, lazyRule, moduleLoader } from "@stateward/core";
import { REACT_FACTS, REACT_FACTS_VERIFIED } from "./facts.js";
import { guarantees } from "./latest-wins-guarantee.js";
import { RULES } from "./rules.meta.js";

/** Each rule's module, imported the first time the rule is on. */
const load = {
  dependencyChangesEveryRender: moduleLoader(() => import("./dependency-changes-every-render.js")),
  effectCopiesDerivedValue: moduleLoader(() => import("./effect-copies-derived-value.js")),
  stateCopiesProp: moduleLoader(() => import("./state-copies-prop.js")),
  effectLoops: moduleLoader(() => import("./effect-loops.js")),
  effectMissingCleanup: moduleLoader(() => import("./effect-missing-cleanup.js")),
  effectResponseRace: moduleLoader(() => import("./effect-response-race.js")),
  timerRunsAfterUnmount: moduleLoader(() => import("./timer-runs-after-unmount.js")),
  closureReadsStaleState: moduleLoader(() => import("./closure-reads-stale-state.js")),
  indexKeyOnReorderedList: moduleLoader(() => import("./index-key-on-reordered-list.js")),
};

export function react() {
  return definePlugin({
    name: "react",
    renamed: {
      // 1.2.0 moved this rule to the react-context pack.
      "react/provider-value-changes-every-render":
        "react-context/provider-value-changes-every-render",
      // A team convention, off in every preset (R129): the id says so.
      "react/index-key-on-reordered-list": "react/convention/index-key-on-reordered-list",
    },
    facts: REACT_FACTS,
    factsVerified: REACT_FACTS_VERIFIED,
    description:
      "Values that effects and memoized components depend on keep their identity; effects do not copy state, loop, leak or race; state updates see the latest state; flags do not stand in for one state.",
    rules: {
      "dependency-changes-every-render": lazyRule(
        RULES["dependency-changes-every-render"],
        load.dependencyChangesEveryRender,
        (module) => module.dependencyChangesEveryRender,
      ),
      "effect-copies-derived-value": lazyRule(
        RULES["effect-copies-derived-value"],
        load.effectCopiesDerivedValue,
        (module) => module.effectCopiesDerivedValue,
      ),
      "state-copies-prop": lazyRule(
        RULES["state-copies-prop"],
        load.stateCopiesProp,
        (module) => module.stateCopiesProp,
      ),
      "effect-loops": lazyRule(
        RULES["effect-loops"],
        load.effectLoops,
        (module) => module.effectLoops,
      ),
      "effect-missing-cleanup": lazyRule(
        RULES["effect-missing-cleanup"],
        load.effectMissingCleanup,
        (module) => module.effectMissingCleanup,
      ),
      "effect-response-race": lazyRule(
        RULES["effect-response-race"],
        load.effectResponseRace,
        (module) => module.effectResponseRace,
      ),
      "timer-runs-after-unmount": lazyRule(
        RULES["timer-runs-after-unmount"],
        load.timerRunsAfterUnmount,
        (module) => module.timerRunsAfterUnmount,
      ),
      "closure-reads-stale-state": lazyRule(
        RULES["closure-reads-stale-state"],
        load.closureReadsStaleState,
        (module) => module.closureReadsStaleState,
      ),
      "convention/index-key-on-reordered-list": lazyRule(
        RULES["convention/index-key-on-reordered-list"],
        load.indexKeyOnReorderedList,
        (module) => module.indexKeyOnReorderedList,
      ),
    },
    editor: { guarantees },
  });
}
