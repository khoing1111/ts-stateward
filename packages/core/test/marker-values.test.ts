import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FileRule } from "../src/internal.js";
import type { Literal } from "../src/types.js";
import { checkFixture } from "../src/testing.js";
import { meta, plugin } from "./probe-plugin.js";

let dir = "";

function show(values: readonly Literal[] | "not-finite" | undefined): string {
  return typeof values === "object" ? values.map((one) => one.label).join(" ") : String(values);
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "stateward-marker-values-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** For every `probe(x)`: what `markerValuesOf(x, "__mark")` says. */
const probe: FileRule = {
  kind: "file",
  meta,
  check(ctx) {
    const visit = (node: ts.Node): void => {
      const argument = ts.isCallExpression(node) ? node.arguments[0] : undefined;
      if (argument !== undefined) {
        ctx.report({
          node,
          hint: "probe hint",
          message: `${argument.getText(ctx.sourceFile)}: ${show(ctx.types.markerValuesOf(argument, "__mark"))}`,
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(ctx.sourceFile);
  },
};

function answers(source: string): string[] {
  writeFileSync(
    path.join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        module: "NodeNext",
        moduleResolution: "NodeNext",
        noEmit: true,
        types: [],
      },
      files: ["a.ts"],
    }),
  );
  writeFileSync(path.join(dir, "a.ts"), source);
  return checkFixture(dir, [plugin({ probe })]).findings.map((f) => f.message);
}

describe("TypeQueries.markerValuesOf", () => {
  it("reads the literals of an optional marker property, without its `undefined`", () => {
    expect(
      answers(
        [
          "declare function probe(value: unknown): void;",
          "interface Mark<K extends string> { readonly __mark?: K }",
          'declare const two: Mark<"a" | "b">;',
          "declare const wide: Mark<string>;",
          'declare const required: { __mark: "a" };',
          'declare const none: { other?: "a" };',
          "probe(two);",
          "probe(wide);",
          "probe(required);",
          "probe(none);",
        ].join("\n"),
      ),
    ).toEqual(['two: "a" "b"', "wide: not-finite", "required: undefined", "none: undefined"]);
  });
});
