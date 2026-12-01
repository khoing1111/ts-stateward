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
  dir = mkdtempSync(path.join(tmpdir(), "stateward-opentype-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Reports each element of an array literal, and each type argument of `T<…>`, as `open` or `closed`. */
const openProbe: FileRule = {
  kind: "file",
  meta,
  check(ctx) {
    const say = (node: ts.Node): void => {
      ctx.report({
        node,
        hint: "probe hint",
        message: `${node.getText()}: ${ctx.types.isOpenType(node) ? "open" : "closed"}`,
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

describe("TypeQueries.isOpenType", () => {
  it("reads `any` and `unknown` from the type, for an expression and for a type node, whatever they are named", () => {
    writeFileSync(path.join(dir, "tsconfig.json"), '{ "include": ["*.ts"] }\n');
    writeFileSync(
      path.join(dir, "a.ts"),
      [
        "type Loose = unknown;",
        "interface unknown_ { x: 1 }",
        "declare const a: any;",
        "declare const u: unknown;",
        "declare const l: Loose;",
        "declare const s: string;",
        "declare const o: unknown_;",
        "declare const m: string | unknown;",
        "export const all = [a, u, l, s, o, m];",
        "export type T<X> = X;",
        "export type Open = T<Loose>;",
        "export type Closed = T<unknown_>;",
        "export type Plain = T<string | undefined>;",
        "",
      ].join("\n"),
    );
    const { findings } = checkFixture(dir, [plugin({ probe: openProbe })]);
    expect(findings.map((one) => one.message)).toEqual([
      "a: open",
      "u: open",
      "l: open",
      "s: closed",
      "o: closed",
      "m: open",
      "Loose: open",
      "unknown_: closed",
      "string | undefined: closed",
    ]);
  });
});
