import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FileRule } from "../src/internal.js";
import { checkFixture } from "../src/testing.js";
import { meta, plugin } from "./probe-plugin.js";

let dir = "";

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "stateward-array-can-be-empty-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** For every `probe(x)`: what `arrayCanBeEmpty` says of `x`. */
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
          message: `${argument.getText(ctx.sourceFile)}: ${String(ctx.types.arrayCanBeEmpty(argument))}`,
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

describe("TypeQueries.arrayCanBeEmpty", () => {
  it("is true for arrays and tuples with no required element, false for non-empty tuples", () => {
    expect(
      answers(
        [
          "declare function probe(value: unknown): void;",
          "type NonEmpty = [number, ...number[]];",
          "declare const list: number[];",
          "declare const frozen: readonly number[];",
          "declare const rest: [...number[]];",
          "declare const optional: [number?];",
          "declare const one: NonEmpty;",
          "declare const pair: readonly [string, string];",
          "declare const either: NonEmpty | number[];",
          "declare const maybe: NonEmpty | undefined;",
          "probe(list);",
          "probe(frozen);",
          "probe(rest);",
          "probe(optional);",
          "probe(one);",
          "probe(pair);",
          "probe(either);",
          "probe(maybe);",
        ].join("\n"),
      ),
    ).toEqual([
      "list: true",
      "frozen: true",
      "rest: true",
      "optional: true",
      "one: false",
      "pair: false",
      "either: true",
      "maybe: false",
    ]);
  });

  it("is undefined for a type that is not an array or a tuple", () => {
    expect(
      answers(
        [
          "declare function probe(value: unknown): void;",
          "declare const set: Set<number>;",
          "declare const text: string;",
          "declare const mixed: number[] | string;",
          "declare const loose: any;",
          "probe(set);",
          "probe(text);",
          "probe(mixed);",
          "probe(loose);",
        ].join("\n"),
      ),
    ).toEqual(["set: undefined", "text: undefined", "mixed: undefined", "loose: undefined"]);
  });
});
