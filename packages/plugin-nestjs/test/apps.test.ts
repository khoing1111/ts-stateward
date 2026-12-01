import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { check, shown } from "./helpers.js";

const RULES = ["nestjs/input-type-mismatch", "nestjs/shutdown-hooks-not-enabled"];

describe("the app that serves the routes", () => {
  it("reads the app that listens, not one that reads config, runs seeds or is a preview", () => {
    const findings = shown(check("apps", RULES), (file) => readFileSync(file, "utf8"));
    expect(findings).toEqual([
      {
        kind: "problem",
        file: "users.controller.ts",
        at: "page",
        message: "`page` is declared `number` but Nest passes it as a string",
        hint: 'add `ParseIntPipe`: `@Query("page", ParseIntPipe)`',
      },
    ]);
  });
});
