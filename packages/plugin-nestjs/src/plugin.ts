import { definePlugin, lazyRule, moduleLoader } from "@stateward/core";
import { guarantees } from "./guarantees.js";
import { RULES } from "./rules.meta.js";
import { routesReport } from "./routes.js";

/** Each rule's module, imported the first time the rule is on. */
const load = {
  inputTypeMismatch: moduleLoader(() => import("./input-type-mismatch.js")),
  validatorTypeMismatch: moduleLoader(() => import("./validator-type-mismatch.js")),
  optionalAllowsNull: moduleLoader(() => import("./optional-allows-null.js")),
  conversionGivesWrongValue: moduleLoader(() => import("./conversion-gives-wrong-value.js")),
  undeclaredFieldsAccepted: moduleLoader(() => import("./undeclared-fields-accepted.js")),
  unauthenticatedRoute: moduleLoader(() => import("./unauthenticated-route.js")),
  singletonBecomesRequestScoped: moduleLoader(
    () => import("./singleton-becomes-request-scoped.js"),
  ),
  configTypeMismatch: moduleLoader(() => import("./config-type-mismatch.js")),
  bodyDroppedBy204: moduleLoader(() => import("./body-dropped-by-204.js")),
  shutdownHooksNotEnabled: moduleLoader(() => import("./shutdown-hooks-not-enabled.js")),
  statefulSingleton: moduleLoader(() => import("./stateful-singleton.js")),
  errorBecomes500: moduleLoader(() => import("./error-becomes-500.js")),
  guardIgnoresClassDecorator: moduleLoader(() => import("./guard-ignores-class-decorator.js")),
  deleteReturns404: moduleLoader(() => import("./delete-returns-404.js")),
};

export function nestjs() {
  return definePlugin({
    name: "nestjs",
    // A convention the project states, off until it does (R134): the id says so.
    renamed: {
      "nestjs/unauthenticated-route": "nestjs/convention/unauthenticated-route",
    },
    description:
      "NestJS (experimental): what handlers receive and send, guards, provider scopes and config reads, checked against their types.",
    rules: {
      "input-type-mismatch": lazyRule(
        RULES["input-type-mismatch"],
        load.inputTypeMismatch,
        (module) => module.inputTypeMismatch,
      ),
      "validator-type-mismatch": lazyRule(
        RULES["validator-type-mismatch"],
        load.validatorTypeMismatch,
        (module) => module.validatorTypeMismatch,
      ),
      "optional-allows-null": lazyRule(
        RULES["optional-allows-null"],
        load.optionalAllowsNull,
        (module) => module.optionalAllowsNull,
      ),
      "conversion-gives-wrong-value": lazyRule(
        RULES["conversion-gives-wrong-value"],
        load.conversionGivesWrongValue,
        (module) => module.conversionGivesWrongValue,
      ),
      "undeclared-fields-accepted": lazyRule(
        RULES["undeclared-fields-accepted"],
        load.undeclaredFieldsAccepted,
        (module) => module.undeclaredFieldsAccepted,
      ),
      "convention/unauthenticated-route": lazyRule(
        RULES["convention/unauthenticated-route"],
        load.unauthenticatedRoute,
        (module) => module.unauthenticatedRoute,
      ),
      "delete-returns-404": lazyRule(
        RULES["delete-returns-404"],
        load.deleteReturns404,
        (module) => module.deleteReturns404,
      ),
      "guard-ignores-class-decorator": lazyRule(
        RULES["guard-ignores-class-decorator"],
        load.guardIgnoresClassDecorator,
        (module) => module.guardIgnoresClassDecorator,
      ),
      "singleton-becomes-request-scoped": lazyRule(
        RULES["singleton-becomes-request-scoped"],
        load.singletonBecomesRequestScoped,
        (module) => module.singletonBecomesRequestScoped,
      ),
      "config-type-mismatch": lazyRule(
        RULES["config-type-mismatch"],
        load.configTypeMismatch,
        (module) => module.configTypeMismatch,
      ),
      "body-dropped-by-204": lazyRule(
        RULES["body-dropped-by-204"],
        load.bodyDroppedBy204,
        (module) => module.bodyDroppedBy204,
      ),
      "shutdown-hooks-not-enabled": lazyRule(
        RULES["shutdown-hooks-not-enabled"],
        load.shutdownHooksNotEnabled,
        (module) => module.shutdownHooksNotEnabled,
      ),
      "stateful-singleton": lazyRule(
        RULES["stateful-singleton"],
        load.statefulSingleton,
        (module) => module.statefulSingleton,
      ),
      "error-becomes-500": lazyRule(
        RULES["error-becomes-500"],
        load.errorBecomes500,
        (module) => module.errorBecomes500,
      ),
    },
    editor: { guarantees },
    reports: { routes: routesReport },
    // Removed in R135: 0 problems and 1,156 "not checked" on 17 projects.
    removed: ["nestjs/excluded-field-in-response"],
  });
}
