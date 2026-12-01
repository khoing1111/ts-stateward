import ts from "@stateward/core/typescript";
import { checkFixture } from "@stateward/core/testing";
import type { Plugin } from "@stateward/core";
import { describe, expect, it } from "vitest";
import { dtoClass } from "../src/dto.js";
import { fixture } from "./helpers.js";

/** For every class of a file: the validators of its fields that are not read, as their messages. */
const probe: Plugin = {
  name: "probe",
  description: "probe plugin",
  rules: {
    "dto-validators": {
      kind: "file",
      meta: {
        description: "probe",
        defaultSeverity: "warning",
        tier: "core",
        group: "probes",
        explain: "probe explain",
      },
      check(ctx) {
        for (const statement of ctx.sourceFile.statements) {
          if (!ts.isClassDeclaration(statement)) continue;
          for (const field of dtoClass(ctx.types, statement).fields) {
            for (const validator of field.validators) {
              if (validator.kind !== "unread") continue;
              ctx.report({ node: statement, hint: validator.hint, message: validator.message });
            }
          }
        }
      },
    },
  },
};

describe("the facts table: decorators of packages that do not validate", () => {
  it("is not checked on a NestJS version whose docs stateward has not read", () => {
    const { findings } = checkFixture(fixture("nest6-dto"), [probe]);
    expect(findings.map((one) => ({ message: one.message, hint: one.hint }))).toEqual([
      {
        message:
          "not checked: what `@Column()` accepts: stateward has no evidence for `@nestjs/common@6.11.11`",
        hint: "check it by hand for this version of `@nestjs/common`",
      },
    ]);
  });
});
