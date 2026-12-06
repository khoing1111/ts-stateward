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
  dir = mkdtempSync(path.join(tmpdir(), "stateward-builtin-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Reports each element of an array literal, and each type argument of `T<…>`, with what the queries read. */
const builtinProbe: FileRule = {
  kind: "file",
  meta,
  check(ctx) {
    const say = (node: ts.Node): void => {
      const asIs = ctx.types.builtinTypeOf(node, "as-is") ?? "-";
      const awaited = ctx.types.builtinTypeOf(node, "awaited") ?? "-";
      const isFalse = ts.isTypeNode(node) ? "" : ` ${ctx.types.canBeFalse(node) ? "false" : "-"}`;
      ctx.report({
        node,
        hint: "probe hint",
        message: `${node.getText()}: ${asIs} ${awaited}${isFalse}`,
      });
    };
    const visit = (node: ts.Node): void => {
      if (ts.isArrayLiteralExpression(node)) node.elements.forEach(say);
      if (ts.isTypeReferenceNode(node) && node.typeName.getText() === "T") {
        node.typeArguments?.forEach(say);
      }
      ts.forEachChild(node, visit);
    };
    visit(ctx.sourceFile);
  },
};

describe("TypeQueries.builtinTypeOf and canBeFalse", () => {
  it("read the type's flags, for an expression and for a type node, whatever the type is named, and tell a type that does not resolve from `any`", () => {
    writeFileSync(
      path.join(dir, "tsconfig.json"),
      '{ "include": ["*.ts"], "compilerOptions": { "strict": true } }\n',
    );
    writeFileSync(
      path.join(dir, "a.ts"),
      [
        "type Nothing = void;",
        "interface never_ { x: 1 }",
        "declare function fail(): never;",
        "declare const p: Promise<undefined>;",
        "declare const b: boolean;",
        "declare const t: true;",
        "declare const n: null;",
        "declare const o: never_;",
        "declare const f: string | false;",
        "declare const a: any;",
        "// @ts-expect-error: the package is missing on purpose",
        'import type { Missing } from "missing-package";',
        "declare const m: Missing | undefined;",
        "export const all = [fail(), p, b, t, n, o, f, a, m];",
        "export type T<X> = X;",
        "export type A = T<Nothing>;",
        "export type B = T<Promise<never>>;",
        "export type C = T<never_>;",
        "export type D = T<void | string>;",
        "export type E = T<Missing>;",
        "",
      ].join("\n"),
    );
    const { findings } = checkFixture(dir, [plugin({ probe: builtinProbe })]);
    expect(findings.map((one) => one.message)).toEqual([
      "fail(): never never -",
      "p: - undefined -",
      "b: - - false",
      "t: - - -",
      "n: null null -",
      "o: - - -",
      "f: - - false",
      "a: any any false",
      "m: unresolved unresolved false",
      "Nothing: void void",
      "Promise<never>: - never",
      "never_: - -",
      "void | string: - -",
      "Missing: unresolved unresolved",
    ]);
  });
});
