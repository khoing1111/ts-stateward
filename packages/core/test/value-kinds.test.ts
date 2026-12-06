import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterEach, beforeEach, describe as group, expect, it } from "vitest";
import type { FileRule } from "../src/internal.js";
import { checkFixture } from "../src/testing.js";
import type { ValueKind } from "../src/index.js";
import { meta, plugin } from "./probe-plugin.js";

function describe(kinds: readonly ValueKind[] | "unknown"): string {
  if (kinds === "unknown") return "unknown";
  return kinds
    .map((kind) => {
      switch (kind.kind) {
        case "literal":
          return kind.literal.label;
        case "array":
          return `${kind.canBeEmpty ? "array" : "non-empty array"}(${kind.text})`;
        case "string":
        case "other":
          return `${kind.kind}(${kind.text})`;
      }
    })
    .join(" ");
}

let dir = "";

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "stateward-value-kinds-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** For every `probe(x)`: what `valueKindsOf` says of `x`, one word per kind. */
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
          message: `${argument.getText(ctx.sourceFile)}: ${describe(ctx.types.valueKindsOf(argument))}`,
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

group("TypeQueries.valueKindsOf", () => {
  it("lists literals, strings, arrays and other values, and unknown for any", () => {
    expect(
      answers(
        [
          "declare function probe(value: unknown): void;",
          "declare const flag: boolean;",
          "declare const text: string | null;",
          'declare const status: "idle" | "done" | undefined;',
          "declare const list: number[];",
          "declare const pair: [number, number];",
          "declare const count: number;",
          "declare const user: { name: string } | null;",
          "declare const loose: any;",
          "declare const call: (() => void) | Date | null;",
          "probe(flag);",
          "probe(text);",
          "probe(status);",
          "probe(list);",
          "probe(pair);",
          "probe(count);",
          "probe(user);",
          "probe(loose);",
          "probe(call);",
        ].join("\n"),
      ),
    ).toEqual([
      "flag: false true",
      "text: null string(string)",
      'status: "done" "idle" undefined',
      "list: array(number[])",
      "pair: non-empty array([number, number])",
      "count: other(number)",
      "user: null other({ name: string; })",
      "loose: unknown",
      "call: null other((() => void) | Date)",
    ]);
  });
});

/** For every shorthand property: the declarations `symbolAt` and `valueSymbolAt` give. */
const shorthandProbe: FileRule = {
  kind: "file",
  meta,
  check(ctx) {
    const kindOf = (symbol: ReturnType<typeof ctx.types.symbolAt>): string => {
      const node = symbol === undefined ? undefined : ctx.types.declarationOf(symbol)?.node;
      return node === undefined ? "none" : ts.SyntaxKind[node.kind];
    };
    const visit = (node: ts.Node): void => {
      if (ts.isShorthandPropertyAssignment(node)) {
        ctx.report({
          node,
          hint: "probe hint",
          message: `${node.name.text}: ${kindOf(ctx.types.symbolAt(node.name))} ${kindOf(ctx.types.valueSymbolAt(node.name))}`,
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(ctx.sourceFile);
  },
};

group("TypeQueries.valueSymbolAt", () => {
  it("gives the variable a shorthand property reads, where symbolAt gives the property", () => {
    writeFileSync(
      path.join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: { strict: true, noEmit: true, types: [] },
        files: ["a.ts"],
      }),
    );
    writeFileSync(path.join(dir, "a.ts"), "const setOn = 1;\nexport const value = { setOn };\n");
    const found = checkFixture(dir, [plugin({ probe: shorthandProbe })]).findings;
    expect(found.map((finding) => finding.message)).toEqual([
      "setOn: ShorthandPropertyAssignment VariableDeclaration",
    ]);
  });
});
