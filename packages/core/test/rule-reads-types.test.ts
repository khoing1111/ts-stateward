import ts from "typescript";
import { describe, expect, it } from "vitest";
import { fixturePath, posix } from "./fixture-path.js";

/*
 * A rule that names the analyses it reads in its type (`ProjectRule`'s fourth parameter) must list
 * exactly those in `reads`: these tests compile small rule files (fixtures/rule-reads) and read
 * the compiler's errors, as config-types.test.ts does.
 */

function errorsOf(file: string): string {
  const fixture = posix(fixturePath(`rule-reads/${file}`));
  const program = ts.createProgram([fixture], {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    lib: ["lib.es2023.d.ts"],
    types: [],
    strict: true,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: true,
    verbatimModuleSyntax: true,
    isolatedModules: true,
    skipLibCheck: true,
    noEmit: true,
  });
  return ts
    .getPreEmitDiagnostics(program)
    .filter((diagnostic) => posix(diagnostic.file?.fileName ?? "") === fixture)
    .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"))
    .join("\n");
}

describe("the reads of a rule that types its analyses", () => {
  it("accepts every analysis listed once, in any order, and no reads on an untyped rule", () => {
    expect(errorsOf("valid.ts")).toBe("");
  });

  it("requires reads", () => {
    expect(errorsOf("missing-reads.ts")).toContain("Property 'reads' is missing");
  });

  it("requires every analysis the type names", () => {
    expect(errorsOf("partial-reads.ts")).toContain("Source has 1 element(s) but target requires 2");
  });

  it("refuses an analysis the type does not name", () => {
    expect(errorsOf("other-read.ts")).toContain('"m/names"');
  });
});
