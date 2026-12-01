import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FileRule, MetadataType } from "../src/internal.js";
import { checkFixture } from "../src/testing.js";
import { meta, plugin } from "./probe-plugin.js";

let dir = "";

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "stateward-metadata-type-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** How the emitted JavaScript spells a constructor. */
function spelled(type: MetadataType): string {
  switch (type.kind) {
    case "global":
      return type.name;
    case "undefined":
      return "void 0";
    case "class":
      return type.name;
    case "unresolved":
      return `typeof ${type.name}`;
    default: {
      const unreachable: never = type;
      return unreachable;
    }
  }
}

/**
 * Reports `<member>: <type> / <withoutNullish>` for every decorated property and parameter, one
 * line each, in one finding (a file shows at most 20 findings of a rule).
 */
const metadataProbe: FileRule = {
  kind: "file",
  meta,
  check(ctx) {
    const lines: string[] = [];
    const visit = (node: ts.Node): void => {
      const decorated =
        (ts.isPropertyDeclaration(node) || ts.isParameter(node)) &&
        ts.getDecorators(node) !== undefined;
      if (decorated) {
        const member = ts.isParameter(node) ? node.parent : node;
        const name =
          ts.isMethodDeclaration(member) || ts.isPropertyDeclaration(member)
            ? member.name.getText(ctx.sourceFile)
            : "?";
        const found = ctx.types.metadataTypeOf(node);
        lines.push(
          found.kind === "not-emitted"
            ? `${name}: not emitted`
            : `${name}: ${spelled(found.type)} / ${spelled(found.withoutNullish)}`,
        );
      }
      ts.forEachChild(node, visit);
    };
    visit(ctx.sourceFile);
    if (lines.length > 0) {
      ctx.report({ node: ctx.sourceFile, hint: "probe hint", message: lines.join("\n") });
    }
  },
};

const OPTIONS = {
  target: "ES2022",
  module: "CommonJS",
  experimentalDecorators: true,
  emitDecoratorMetadata: true,
  types: [],
};

/** Every declaration form whose metadata TypeScript writes, as a property and as a parameter. */
const TABLE: readonly (readonly [name: string, type: string])[] = [
  ["str", "string"],
  ["num", "number"],
  ["bool", "boolean"],
  ["strLiterals", '"a" | "b"'],
  ["numLiterals", "1 | 2"],
  ["negative", "-1"],
  ["trueLiteral", "true"],
  ["template", "`id-${string}`"],
  ["stringEnum", "Color"],
  ["numericEnum", "Level"],
  ["mixedEnum", "Mixed"],
  ["enumMember", "Level.Low"],
  ["numOrUndefined", "number | undefined"],
  ["strOrNull", "string | null"],
  ["strOrNum", "string | number"],
  ["strOrStr", "string | `x${string}`"],
  ["marker", "string & { readonly __brand?: true }"],
  ["numAlias", "Id"],
  ["unionAlias", "Status"],
  ["nullableAlias", "MaybeCount"],
  ["iface", "Shape"],
  ["klass", "Point"],
  ["klassOrUndefined", "Point | undefined"],
  ["klassTwice", "Point | Point"],
  ["typeOnlyClass", "Imported"],
  ["array", "number[]"],
  ["genericArray", "Array<string>"],
  ["readonlyArray", "readonly string[]"],
  ["tuple", "[number, string]"],
  ["promise", "Promise<number>"],
  ["fn", "() => void"],
  ["ctor", "new () => Point"],
  ["unknownType", "unknown"],
  ["anyType", "any"],
  ["neverType", "never"],
  ["voidType", "void"],
  ["nullType", "null"],
  ["undefinedType", "undefined"],
  ["objectType", "object"],
  ["literalObject", "{ a: number }"],
  ["bigintType", "bigint"],
  ["symbolType", "symbol"],
  ["date", "Date"],
  ["map", "Map<string, number>"],
  ["keyofType", "keyof Point"],
  ["indexed", 'Point["x"]'],
  ["parenthesized", "(number)"],
  ["conditional", "Point extends object ? string : number"],
  ["missing", "NotDeclared"],
  ["callable", "Handler"],
  ["typeParam", "T"],
];

function source(): string {
  return [
    "declare function D(...args: unknown[]): void;",
    "import type { Imported } from './b';",
    'enum Color { Red = "red", Blue = "blue" }',
    "enum Level { Low, High }",
    'enum Mixed { A = 1, B = "b" }',
    "type Id = number;",
    'type Status = "on" | "off";',
    "type MaybeCount = number | undefined;",
    "type Handler = (value: string) => void;",
    "type Shape = { kind: string };",
    "class Point { x = 1; }",
    "export class Table<T extends number> {",
    ...TABLE.map(([name, type]) => `  @D p_${name}!: ${type};`),
    "  @D optional?: number;",
    ...TABLE.map(([name, type]) => `  m_${name}(@D value: ${type}) { return value; }`),
    "  m_optional(@D value?: number) { return value; }",
    "  m_rest(@D ...values: number[]) { return values; }",
    "  m_restGeneric(@D ...values: Array<string>) { return values; }",
    "  m_untyped(@D value) { return value; }",
    "}",
    "",
  ].join("\n");
}

/** What `tsc` writes for each decorated member of `Table`: `<member>: <constructor>`. */
function emitted(compilerOptions: Record<string, unknown>): string[] {
  const parsed = ts.convertCompilerOptionsFromJson(compilerOptions, dir);
  const program = ts.createProgram([path.join(dir, "a.ts")], parsed.options);
  let js = "";
  program.emit(program.getSourceFile(path.join(dir, "a.ts")), (name, text) => {
    if (name.endsWith("a.js")) js = text;
  });
  const lines: string[] = [];
  for (const block of js.split("__decorate([").slice(1)) {
    const member = /\], Table\.prototype, "(\w+)"/.exec(block)?.[1];
    if (member === undefined) continue;
    const types =
      /"design:paramtypes", \[(.*)\]\)/.exec(block)?.[1] ??
      /"design:type", (.*)\)/.exec(block)?.[1];
    if (types === undefined) continue;
    const value = types.includes("typeof")
      ? `typeof ${/typeof (\w+) !==/.exec(types)?.[1] ?? "?"}`
      : types;
    lines.push(`${member}: ${value}`);
  }
  return lines;
}

function project(compilerOptions: Record<string, unknown>): void {
  writeFileSync(path.join(dir, "a.ts"), source());
  writeFileSync(path.join(dir, "b.ts"), "export class Imported { y = 2; }\n");
  writeFileSync(
    path.join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: { ...compilerOptions, noEmit: true },
      files: ["a.ts", "b.ts"],
    }),
  );
}

function probed(): string[] {
  return checkFixture(dir, [plugin({ probe: metadataProbe })]).findings.flatMap((finding) =>
    finding.message.split("\n"),
  );
}

function answered(): { types: string[]; withoutNullish: string[] } {
  const messages = probed();
  return {
    types: messages.map((message) => message.replace(/ \/ .*$/, "")),
    withoutNullish: messages.map((message) => message.replace(/: .* \/ /, ": ")),
  };
}

describe("TypeQueries.metadataTypeOf", () => {
  it("gives what tsc writes, under strictNullChecks", () => {
    const options = { ...OPTIONS, strict: true };
    project(options);
    const expected = emitted(options);
    expect(expected.length).toBe(TABLE.length * 2 + 5);
    expect(answered().types).toEqual(expected);
  });

  it("gives what tsc writes without strictNullChecks", () => {
    const options = { ...OPTIONS, strict: false };
    project(options);
    const expected = emitted(options);
    const { types, withoutNullish } = answered();
    expect(types).toEqual(expected);
    // Without strictNullChecks, the two answers are the same.
    expect(withoutNullish).toEqual(expected);
  });

  it("leaves null and undefined out of unions in withoutNullish", () => {
    project({ ...OPTIONS, strict: true });
    const { withoutNullish } = answered();
    expect(withoutNullish).toEqual(
      expect.arrayContaining([
        "p_numOrUndefined: Number",
        "p_strOrNull: String",
        "p_klassOrUndefined: Point",
        "m_numOrUndefined: Number",
        "m_optional: Number",
      ]),
    );
  });

  it("says when the tsconfig does not emit decorator metadata", () => {
    project({ ...OPTIONS, emitDecoratorMetadata: false });
    const messages = probed();
    expect(messages.length).toBe(TABLE.length * 2 + 5);
    expect(new Set(messages.map((message) => message.replace(/^.*: /, "")))).toEqual(
      new Set(["not emitted"]),
    );
  });
});
