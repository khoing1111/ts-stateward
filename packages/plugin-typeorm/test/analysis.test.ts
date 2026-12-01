import path from "node:path";
import { describe, expect, it } from "vitest";
import { defineRule, definePlugin } from "@stateward/core";
import { checkFixture } from "@stateward/core/testing";
import { typeorm } from "../src/index.js";
import type { TypeormQueries } from "../src/index.js";
import { fixture } from "./helpers.js";

/** A rule of another pack that reads `typeorm/queries` and reports each call it gives. */
const reader = defineRule<
  string,
  Record<string, never>,
  string,
  { "typeorm/queries": TypeormQueries }
>({
  kind: "project",
  meta: {
    description: "reads typeorm/queries",
    defaultSeverity: "warning",
    tier: "core",
    group: "probes",
    explain: "# probe/reader\\n\\nReads the analysis.",
  },
  reads: ["typeorm/queries"],
  summarize: () => "file",
  check(_summaries, ctx) {
    const { files } = ctx.analyses["typeorm/queries"];
    for (const [file, calls] of Object.entries(files)) {
      for (const call of calls) {
        const selected =
          call.selected === null
            ? "-"
            : call.selected.kind === "read"
              ? `[${call.selected.columns.join(", ")}]`
              : `not read: ${call.selected.reason}`;
        ctx.report({
          message: `${path.basename(file)} ${call.method} of ${call.owner ?? "?"}: ${call.effect ?? "?"}, ${call.returns ?? "?"}, selects ${selected}`,
          hint: "probe",
          location: { file, start: call.start, end: call.end },
        });
      }
    }
  },
});

describe("typeorm/queries, the analysis the pack publishes", () => {
  it("gives each query's effect and return from the facts table, and the columns a load selects", () => {
    const probe = definePlugin({ name: "probe", description: "probe", rules: { reader } });
    const { findings } = checkFixture(fixture("analysis"), [typeorm(), probe]);
    expect(
      findings.filter((one) => one.ruleId === "probe/reader").map((one) => one.message),
    ).toEqual([
      "users.ts findOne of Repository: load, entity, selects [id, password]",
      "users.ts getMany of SelectQueryBuilder: load, entities, selects [password]",
      "users.ts findOneBy of Repository: load, entity, selects []",
      "users.ts findOne of Repository: load, entity, selects not read: its options are built outside the call",
      "users.ts delete of Repository: write, other, selects -",
      "users.ts getOne of SelectQueryBuilder: load, entity, selects [password]",
      "users.ts getMany of SelectQueryBuilder: load, entities, selects not read: the query builder is created in another function",
    ]);
  });
});
