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
  dir = mkdtempSync(path.join(tmpdir(), "stateward-instance-classes-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/**
 * For every variable named `probe*`: `<name>: <class>@<path>, …` and `any` when one is met, from
 * `instanceClassesOf` with depth 2; for every type alias named `Probe*`: its properties.
 */
const probe: FileRule = {
  kind: "file",
  meta,
  check(ctx) {
    const visit = (node: ts.Node): void => {
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text.startsWith("probe")
      ) {
        const found = ctx.types.instanceClassesOf(node.name, 2);
        const parts = found.classes.map((one) => `${one.name}@${one.path}`);
        ctx.report({
          node,
          hint: "probe hint",
          message: `${node.name.text}: ${[...parts, ...(found.any ? ["any"] : [])].join(", ")}`,
        });
      }
      if (ts.isTypeAliasDeclaration(node) && node.name.text.startsWith("Probe")) {
        const found = ctx.types.propertyTypesOf(node.type);
        ctx.report({
          node,
          hint: "probe hint",
          message: `${node.name.text}: ${
            found === undefined
              ? "none"
              : found
                  .map(
                    (one) =>
                      `${one.name}${one.optional ? "?" : ""}=${one.text}${one.open ? " (open)" : ""}`,
                  )
                  .join(", ")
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

describe("TypeQueries.instanceClassesOf", () => {
  it("finds class instances through promises, unions, arrays and wrappers, not constructors", () => {
    expect(
      probed(
        [
          "class User { id = 1; owner?: Owner; }",
          "class Owner { name = 'a'; }",
          "class Page<T> { items: T[] = []; }",
          "declare const user: User;",
          "declare const anything: any;",
          "const probeInstance = user;",
          "const probePromise = Promise.resolve(user);",
          "const probeUnion: User | Owner | undefined = user;",
          "const probeArray = [user];",
          "const probeWrapper = { data: [user], total: 1, nested: { deep: { owner: new Owner() } } };",
          "const probeSpread = { ...user };",
          "const probeConstructor = User;",
          "const probeGeneric = new Page<User>();",
          "const probeAny = { data: anything };",
          "const probeNone = 'text';",
          "",
        ].join("\n"),
      ),
    ).toEqual([
      "probeInstance: User@",
      "probePromise: User@",
      "probeUnion: User@, Owner@",
      "probeArray: User@[]",
      "probeWrapper: User@data[]",
      "probeSpread: Owner@owner",
      "probeConstructor: ",
      "probeGeneric: Page@",
      "probeAny: any",
      "probeNone: ",
    ]);
  });
});

describe("TypeQueries.propertyTypesOf", () => {
  it("gives each property of an object type with its type, and nothing for other types", () => {
    expect(
      probed(
        [
          "type Env = { PORT: string; TTL?: number };",
          "type ProbeObject = Env;",
          "type ProbeInferred = ReturnType<() => { b: boolean; a: string[] }>;",
          "type ProbeString = string;",
          "type ProbeOpen = { a: any; b: unknown; c: string | unknown; d: string };",
          "",
        ].join("\n"),
      ),
    ).toEqual([
      "ProbeObject: PORT=string, TTL?=number | undefined",
      "ProbeInferred: a=string[], b=boolean",
      "ProbeString: none",
      "ProbeOpen: a=any (open), b=unknown (open), c=unknown (open), d=string",
    ]);
  });
});

describe("TypeQueries.instanceClassesOf: whole", () => {
  it("marks a class that is a member of an intersection as not the whole type", () => {
    const wholeProbe: FileRule = {
      kind: "file",
      meta,
      check(ctx) {
        const visit = (node: ts.Node): void => {
          if (
            ts.isVariableDeclaration(node) &&
            ts.isIdentifier(node.name) &&
            node.name.text.startsWith("probe")
          ) {
            const found = ctx.types.instanceClassesOf(node.name, 0);
            const parts = found.classes.map((one) => `${one.name}:${one.whole ? "whole" : "part"}`);
            ctx.report({
              node,
              hint: "probe hint",
              message: `${node.name.text}: ${parts.join(", ")}`,
            });
          }
          ts.forEachChild(node, visit);
        };
        visit(ctx.sourceFile);
      },
    };
    writeFileSync(
      path.join(dir, "a.ts"),
      [
        "class User { id = 1; }",
        "declare const plain: User | null;",
        "declare const mixed: User & { orders: number[] };",
        "export const probePlain = plain;",
        "export const probeMixed = mixed;",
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
      checkFixture(dir, [plugin({ probe: wholeProbe })]).findings.map((one) => one.message),
    ).toEqual(["probePlain: User:whole", "probeMixed: User:part"]);
  });
});
