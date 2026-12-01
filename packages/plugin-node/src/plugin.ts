import { definePlugin, lazyRule, moduleLoader } from "@stateward/core";
import { RULES } from "./rules.meta.js";

/** Each rule's module, imported the first time the rule is on. */
const load = {
  abortSignalNotPassed: moduleLoader(() => import("./abort-signal-not-passed.js")),
  externalDataNotValidated: moduleLoader(() => import("./external-data-not-validated.js")),
};

export function node() {
  return definePlugin({
    name: "node",
    description:
      "Node and TypeScript backends (experimental): calls that are not given the `AbortSignal` in scope, and external data used as a type without validation.",
    rules: {
      "abort-signal-not-passed": lazyRule(
        RULES["abort-signal-not-passed"],
        load.abortSignalNotPassed,
        (module) => module.abortSignalNotPassed,
      ),
      "external-data-not-validated": lazyRule(
        RULES["external-data-not-validated"],
        load.externalDataNotValidated,
        (module) => module.externalDataNotValidated,
      ),
    },
  });
}
