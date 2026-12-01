import { definePlugin, lazyRule, moduleLoader } from "@stateward/core";
import { queries } from "./analysis.js";
import { RULES } from "./rules.meta.js";

/** Each rule's module, imported the first time the rule is on. */
const load = {
  whereConditionDropped: moduleLoader(() => import("./where-condition-dropped.js")),
  queryOutsideTransaction: moduleLoader(() => import("./query-outside-transaction.js")),
  writeIgnoresVersionColumn: moduleLoader(() => import("./write-ignores-version-column.js")),
  timestampWithoutTimeZone: moduleLoader(() => import("./timestamp-without-time-zone.js")),
  unstablePageOrder: moduleLoader(() => import("./unstable-page-order.js")),
  limitCountsJoinedRows: moduleLoader(() => import("./limit-counts-joined-rows.js")),
  lostUpdate: moduleLoader(() => import("./lost-update.js")),
  upsertWithoutUniqueConstraint: moduleLoader(
    () => import("./upsert-without-unique-constraint.js"),
  ),
  relationNotLoaded: moduleLoader(() => import("./relation-not-loaded.js")),
  synchronizeEnabled: moduleLoader(() => import("./synchronize-enabled.js")),
  queryInLoop: moduleLoader(() => import("./query-in-loop.js")),
};

export function typeorm() {
  return definePlugin({
    name: "typeorm",
    description:
      "TypeORM (experimental): queries that lose a condition or leave their transaction, unstable or miscounted pages, lost updates, unchecked version columns, upserts without a unique constraint, unloaded relations, N+1 queries, and schema settings that lose data.",
    rules: {
      "where-condition-dropped": lazyRule(
        RULES["where-condition-dropped"],
        load.whereConditionDropped,
        (module) => module.whereConditionDropped,
      ),
      "query-outside-transaction": lazyRule(
        RULES["query-outside-transaction"],
        load.queryOutsideTransaction,
        (module) => module.queryOutsideTransaction,
      ),
      "write-ignores-version-column": lazyRule(
        RULES["write-ignores-version-column"],
        load.writeIgnoresVersionColumn,
        (module) => module.writeIgnoresVersionColumn,
      ),
      "timestamp-without-time-zone": lazyRule(
        RULES["timestamp-without-time-zone"],
        load.timestampWithoutTimeZone,
        (module) => module.timestampWithoutTimeZone,
      ),
      "unstable-page-order": lazyRule(
        RULES["unstable-page-order"],
        load.unstablePageOrder,
        (module) => module.unstablePageOrder,
      ),
      "limit-counts-joined-rows": lazyRule(
        RULES["limit-counts-joined-rows"],
        load.limitCountsJoinedRows,
        (module) => module.limitCountsJoinedRows,
      ),
      "lost-update": lazyRule(RULES["lost-update"], load.lostUpdate, (module) => module.lostUpdate),
      "upsert-without-unique-constraint": lazyRule(
        RULES["upsert-without-unique-constraint"],
        load.upsertWithoutUniqueConstraint,
        (module) => module.upsertWithoutUniqueConstraint,
      ),
      "relation-not-loaded": lazyRule(
        RULES["relation-not-loaded"],
        load.relationNotLoaded,
        (module) => module.relationNotLoaded,
      ),
      "synchronize-enabled": lazyRule(
        RULES["synchronize-enabled"],
        load.synchronizeEnabled,
        (module) => module.synchronizeEnabled,
      ),
      "query-in-loop": lazyRule(
        RULES["query-in-loop"],
        load.queryInLoop,
        (module) => module.queryInLoop,
      ),
    },
    analyses: { queries },
    // Removed in R132 (the old id and the id R129 gave it): a value put into SQL text could not be
    // checked reliably.
    removed: ["typeorm/sql-built-from-string", "typeorm/convention/sql-built-from-string"],
  });
}
