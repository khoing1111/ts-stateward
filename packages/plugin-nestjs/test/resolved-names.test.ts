// Library names count only when they resolve to the library's package: a file that imports Nest
// through the project's own re-exports is read, and a project `PipeTransform` or an object's
// `select` property is not taken for Nest's or TypeORM's.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { check, shown } from "./helpers.js";

describe("library names, resolved by declaration", () => {
  it("reads a controller that imports Nest through a barrel, and nothing named like the libraries", () => {
    const found = check("resolved-names", ["nestjs/input-type-mismatch"]);
    expect(shown(found, (file) => readFileSync(file, "utf8"))).toEqual([
      {
        kind: "problem",
        file: "items.controller.ts",
        at: "body",
        message:
          "`body` is typed `Record<string, unknown>`, which TypeScript emits as `Object`, so `ValidationPipe` does not validate it",
        hint: "use a DTO class with class-validator decorators",
      },
      {
        kind: "unknown",
        file: "items.controller.ts",
        at: "n",
        message:
          "not checked: what `ToNumber` gives `n`: its `transform` has no declared return type",
        hint: "declare the return type of `ToNumber.transform`",
      },
    ]);
  });
});
