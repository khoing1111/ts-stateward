import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FileRule, TypeShape } from "../src/internal.js";
import { checkFixture } from "../src/testing.js";
import { meta, plugin } from "./probe-plugin.js";

let dir = "";

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "stateward-type-shape-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A shape as one line: `{ id: string; tags: string[]; note?: string | undefined }`. */
function written(shape: TypeShape | undefined): string {
  if (shape === undefined) return "none";
  switch (shape.kind) {
    case "primitive":
      return shape.name;
    case "literal":
      return shape.literal.label;
    case "union":
      return shape.members.map(written).join(" | ");
    case "array":
      return `${written(shape.element)}[]`;
    case "object":
      return `${shape.name ?? "anonymous"} { ${shape.properties
        .map((one) => `${one.name}${one.optional ? "?" : ""}: ${written(one.shape)}`)
        .join("; ")} }`;
    case "recursive":
      return `↺${shape.name}`;
  }
}

/**
 * For every type alias named `Probe*`: `typeShapeOf` of its type. For every call to a function
 * named `probe*`: `parameterTakesUnknown` of each argument, and `typeShapeOf` of the first one
 * as the call expects it.
 */
const probe: FileRule = {
  kind: "file",
  meta,
  check(ctx) {
    const visit = (node: ts.Node): void => {
      if (ts.isTypeAliasDeclaration(node) && node.name.text.startsWith("Probe")) {
        ctx.report({
          node,
          hint: "probe hint",
          message: `${node.name.text}: ${written(ctx.types.typeShapeOf(node.type, "type"))}`,
        });
      }
      if (ts.isCallExpression(node) && /^(?:\w+\.)?probe/.test(node.expression.getText())) {
        const takes = node.arguments.map((_, index) =>
          String(ctx.types.parameterTakesUnknown(node, index)),
        );
        const [first] = node.arguments;
        const expected = first === undefined ? "none" : ctx.types.typeShapeOf(first, "contextual");
        ctx.report({
          node,
          hint: "probe hint",
          message: `${node.expression.getText()}: ${takes.join(", ")}; ${
            typeof expected === "string" ? expected : written(expected)
          }`,
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(ctx.sourceFile);
  },
};

function probed(source: string): string[] {
  writeFileSync(path.join(dir, "a.ts"), source);
  writeFileSync(
    path.join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: { strict: true, target: "ES2022", noEmit: true, types: [] },
      files: ["a.ts"],
    }),
  );
  return checkFixture(dir, [plugin({ probe })]).findings.map((finding) => finding.message);
}

describe("TypeQueries.typeShapeOf", () => {
  it("reads primitives, literals, arrays and nested objects; gives up on what code cannot test", () => {
    expect(
      probed(
        [
          "type Address = { street: string; zip?: number };",
          "type Order = { id: string; status: 'open' | 'paid'; paid: boolean; total: bigint | null; tags: string[]; address: Address; lines: { sku: string }[] };",
          "type Tree = { name: string; children: Tree[] };",
          "class Plain { id = 1; }",
          "class Hidden { private secret = 1; }",
          "enum Color { Red }",
          "type Page<T> = { items: T[] };",
          "type ProbeOrder = Order;",
          "type ProbeTree = Tree;",
          "type ProbeClass = Plain;",
          "type ProbePrivate = Hidden;",
          "type ProbeEnum = { color: Color };",
          "type ProbeGeneric = Page<Order>;",
          "type ProbeFunction = { run(): void };",
          "type ProbeDate = { at: Date };",
          "type ProbeRecord = Record<string, string>;",
          "type ProbeTuple = [string, number];",
          "type ProbeMaybe = true | undefined;",
          "",
        ].join("\n"),
      ),
    ).toEqual([
      'ProbeOrder: Order { id: string; status: "open" | "paid"; paid: boolean; total: null | bigint; tags: string[]; address: Address { street: string; zip?: undefined | number }; lines: anonymous { sku: string }[] }',
      "ProbeTree: Tree { name: string; children: ↺Tree[] }",
      "ProbeClass: Plain { id: number }",
      "ProbePrivate: none",
      "ProbeEnum: none",
      "ProbeGeneric: none",
      "ProbeFunction: none",
      "ProbeDate: none",
      "ProbeRecord: none",
      "ProbeTuple: none",
      "ProbeMaybe: undefined | true",
    ]);
  });
});

describe("TypeQueries.parameterTakesUnknown", () => {
  it("is true for a parameter declared `unknown` or an unconstrained type parameter", () => {
    expect(
      probed(
        [
          "type Order = { id: string };",
          "declare function probeGuard(value: unknown): value is Order;",
          "declare function probeGeneric<T>(value: T): Order;",
          "declare function probeConstrained<T extends string>(value: T): Order;",
          "declare function probeAny(value: any, other: unknown): Order;",
          "declare function probeRest(...values: unknown[]): Order;",
          "declare function probeTyped(order: Order): void;",
          "declare class Box<V> { probeKeep(value: V): void; }",
          "declare const box: Box<Order>;",
          "declare const data: any;",
          "probeGuard(data);",
          "probeGeneric(data);",
          "probeConstrained('a');",
          "probeAny(data, data);",
          "probeRest(data);",
          "probeTyped(data);",
          "box.probeKeep(data);",
          "",
        ].join("\n"),
      ),
    ).toEqual([
      "probeGuard: true; none",
      "probeGeneric: true; none",
      'probeConstrained: false; "a"',
      "probeAny: false, true; none",
      "probeRest: false; none",
      "probeTyped: false; Order { id: string }",
      "box.probeKeep: false; Order { id: string }",
    ]);
  });
});

/** For every function declared `probe*`: `mayReturnPromise` of it. */
const promiseProbe: FileRule = {
  kind: "file",
  meta,
  check(ctx) {
    for (const statement of ctx.sourceFile.statements) {
      if (ts.isFunctionDeclaration(statement) && statement.name?.text.startsWith("probe")) {
        ctx.report({
          node: statement,
          hint: "probe hint",
          message: `${statement.name.text}: ${String(ctx.types.mayReturnPromise(statement))}`,
        });
      }
    }
  },
};

describe("TypeQueries.mayReturnPromise", () => {
  it("is true for an intersection with a promise, false for one of plain types", () => {
    writeFileSync(
      path.join(dir, "a.ts"),
      [
        "type Tagged = { tag: string };",
        "declare function probeTagged(): Tagged & Promise<number>;",
        "declare function probePlain(): Tagged & { size: number };",
        "declare function probePromise(): Promise<number>;",
        "declare function probeNumber(): number;",
        "",
      ].join("\n"),
    );
    writeFileSync(
      path.join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: { strict: true, target: "ES2022", noEmit: true, types: [] },
        files: ["a.ts"],
      }),
    );
    expect(
      checkFixture(dir, [plugin({ promiseProbe })]).findings.map((finding) => finding.message),
    ).toEqual([
      "probeTagged: true",
      "probePlain: false",
      "probePromise: true",
      "probeNumber: false",
    ]);
  });
});
