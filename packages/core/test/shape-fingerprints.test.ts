import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { computeFingerprints, shapeText } from "../src/backend/fingerprints.js";

let root = "";

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "stateward-shapes-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const OPTIONS: ts.CompilerOptions = {
  strict: true,
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  target: ts.ScriptTarget.ES2022,
  jsx: ts.JsxEmit.Preserve,
  noEmit: true,
  types: [],
};

/** The fingerprint of each file of a project made of `files`, by name. */
function printsOf(
  files: Readonly<Record<string, string>>,
  options: ts.CompilerOptions = OPTIONS,
  /** Bind the program first; the CLI computes fingerprints before it does. */
  bound = true,
): (name: string) => string | undefined {
  const names: string[] = [];
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
    names.push(file.replaceAll("\\", "/"));
  }
  writeFileSync(path.join(root, "package.json"), '{ "type": "module" }');
  const program = ts.createProgram({ rootNames: names, options });
  if (bound) program.getTypeChecker();
  const own = new Set(names);
  const prints = computeFingerprints(
    program,
    own,
    () => undefined,
    () => false,
    () => [],
  );
  const key = (name: string): string => path.join(root, name).replaceAll("\\", "/");
  return (name) => prints.get(key(name));
}

const APP = 'import { make, label } from "./lib.js";\nexport const made = make(label);\n';

/**
 * The importer's fingerprint across an edit of `lib.ts`: whether it stays (what the importer can
 * learn through types is the same). The edited file's own fingerprint always changes.
 */
function importerKeeps(before: string, after: string): boolean {
  const one = printsOf({ "lib.ts": before, "app.ts": APP });
  const two = printsOf({ "lib.ts": after, "app.ts": APP });
  expect(two("lib.ts")).not.toBe(one("lib.ts"));
  return two("app.ts") === one("app.ts");
}

const JSX_APP = 'import * as lib from "./lib.js";\nexport const all = lib;\n';

/** As `importerKeeps`, for a `lib.tsx` that a `.tsx` importer reads. */
function jsxImporterKeeps(before: string, after: string): boolean {
  const one = printsOf({ "lib.tsx": before, "app.tsx": JSX_APP });
  const two = printsOf({ "lib.tsx": after, "app.tsx": JSX_APP });
  expect(two("lib.tsx")).not.toBe(one("lib.tsx"));
  return two("app.tsx") === one("app.tsx");
}

const LIB = [
  "/** Makes a thing. @throws {RangeError} when empty */",
  "export function make(name: string): { name: string } {",
  "  // say why",
  '  if (name === "") throw new RangeError("empty");',
  "  return { name: helper(name) };",
  "}",
  "function helper(name: string) {",
  '  return name + "!";',
  "}",
  'export const label: string = "a";',
  "",
].join("\n");

describe("a file's shape: what its importers can learn about it", () => {
  it("leaves out comments and layout", () => {
    expect(importerKeeps(LIB, `// a comment\n${LIB.replace("  return", "\n\n    return")}`)).toBe(
      true,
    );
    expect(importerKeeps(LIB, LIB.replace("// say why", "/* another reason */"))).toBe(true);
  });

  it("leaves out the body of a function with a declared return type", () => {
    expect(
      importerKeeps(LIB, LIB.replace('throw new RangeError("empty")', "return { name }")),
    ).toBe(true);
  });

  it("leaves out the initializer of a declared const, and a helper only a left-out body uses", () => {
    expect(importerKeeps(LIB, LIB.replace('label: string = "a"', 'label: string = "b"'))).toBe(
      true,
    );
    expect(importerKeeps(LIB, LIB.replace('name + "!"', 'name + "?"'))).toBe(true);
  });

  it("keeps an export's type", () => {
    expect(
      importerKeeps(LIB, LIB.replace("{ name: string }", "{ name: string; id?: number }")),
    ).toBe(false);
    expect(importerKeeps(LIB, LIB.replace("label: string", "label: number"))).toBe(false);
  });

  it("keeps the body of a function whose return type is inferred from it", () => {
    const inferred =
      'export function make(name: string) {\n  return { name };\n}\nexport const label = "a";\n';
    expect(importerKeeps(inferred, inferred.replace("{ name }", "{ name, id: 1 }"))).toBe(false);
    expect(importerKeeps(inferred, inferred.replace('"a"', '"b"'))).toBe(false);
  });

  it("keeps a helper that an export's type names", () => {
    const named =
      'type Name = string;\nexport function make(name: Name): Name {\n  return name;\n}\nexport const label = "a";\n';
    expect(importerKeeps(named, named.replace("type Name = string", "type Name = number"))).toBe(
      false,
    );
  });

  it("keeps the JSDoc of what it keeps: TypeQueries.calleeTags reads its tags", () => {
    // JSDoc is parsed only where the backend asks for it: as the language server parses it.
    const source = (text: string): ts.SourceFile =>
      ts.createSourceFile("/x/lib.ts", text, {
        languageVersion: ts.ScriptTarget.ES2022,
        jsDocParsingMode: ts.JSDocParsingMode.ParseAll,
      });
    const before = shapeText(source(LIB));
    expect(before).toContain("@throws {RangeError}");
    expect(shapeText(source(LIB.replace("RangeError} when", "TypeError} when")))).not.toBe(before);
    expect(shapeText(source(LIB.replace("// say why", "// no reason")))).toBe(before);
  });

  it("keeps whether a declared parameter has an initializer, not what it is", () => {
    const withDefault =
      'export function make(name: string = "x"): string {\n  return name;\n}\nexport const label = "a";\n';
    expect(importerKeeps(withDefault, withDefault.replace('= "x"', '= "y"'))).toBe(true);
    expect(importerKeeps(withDefault, withDefault.replace(' = "x"', ""))).toBe(false);
  });

  it("keeps a top-level `X.y = …` but not where it starts: a comment above it keeps the shape", () => {
    const expando =
      'export function make(name: string): string {\n  return name;\n}\nmake.label = "a";\nexport const label = "a";\n';
    expect(importerKeeps(expando, `// moved\n${expando}`)).toBe(true);
    expect(
      importerKeeps(expando, expando.replace('make.label = "a";', '// why\n\nmake.label = "a";')),
    ).toBe(true);
    expect(
      importerKeeps(
        expando,
        expando.replace('make.label = "a";', 'make.label = "a";\nmake.label = "b";'),
      ),
    ).toBe(false);
    expect(importerKeeps(expando, expando.replace('make.label = "a";\n', ""))).toBe(false);
    const two = expando.replace('make.label = "a";', 'make.label = "a";\nmake.other = 1;');
    const swapped = expando.replace('make.label = "a";', 'make.other = 1;\nmake.label = "a";');
    expect(importerKeeps(two, swapped)).toBe(false);
  });

  it("leaves out the body of a component that returns only JSX, null, undefined or a boolean", () => {
    const component = [
      "export function Panel(props: { open: boolean }) {",
      "  const title = props.open ? 'Open' : 'Closed';",
      "  if (!props.open) return null;",
      "  return <section>{title}</section>;",
      "}",
      "export const Row = () => (<li>row</li>);",
      "export const Empty = () => { if (Math.random() > 1) return false; return <></>; };",
      "",
    ].join("\n");
    // An edit inside a component: what an importer can learn of it is the same.
    expect(
      jsxImporterKeeps(component, component.replace("'Open' : 'Closed'", "'Shown' : 'Hidden'")),
    ).toBe(true);
    expect(
      jsxImporterKeeps(component, component.replace("<section>{title}</section>", "<div />")),
    ).toBe(true);
    expect(jsxImporterKeeps(component, component.replace("<li>row</li>", "<li>{1}</li>"))).toBe(
      true,
    );
    // What it returns is kept: `false` and `true` are different types.
    expect(jsxImporterKeeps(component, component.replace("return false;", "return true;"))).toBe(
      false,
    );
    expect(
      jsxImporterKeeps(component, component.replace("return null;", "return undefined;")),
    ).toBe(false);
  });

  it.each([
    ["a `return` that is not last", "if (Math.random() > 1) return null;\n  console.log(1);"],
    ["a call that never returns at the end", "if (Math.random() > 1) return null;\n  fail();"],
    ["a returned value that is not a literal", "const shown = false;\n  return shown;"],
    ["a bare `return`", "if (Math.random() > 1) return;\n  return <p />;"],
    ["no `return` at all", "console.log(1);"],
    ["a `yield`", "return <p />;"],
    ["a binding named `undefined`", "const undefined = 1;\n  return undefined;"],
  ])("keeps the body of a function with %s", (_case, body) => {
    const generator = body === "return <p />;";
    const before = [
      "declare function fail(): never;",
      `export function${generator ? "*" : ""} View() {`,
      generator ? "  yield 1;" : "  const unused = 0;",
      `  ${body}`,
      "}",
      "",
    ].join("\n");
    expect(
      jsxImporterKeeps(
        before,
        before.replace("const unused = 0;", "const unused = 1;").replace("yield 1;", "yield 2;"),
      ),
    ).toBe(false);
  });

  it("puts only the self-contained augmentations of a module in the global hash", () => {
    const helper = "export function helper() {\n  return 1;\n}\n";
    const setup = (blocks: string): Record<string, string> => ({
      "helper.ts": helper,
      "setup.ts": `import { helper } from "./helper.js";\nexport const ready = helper();\n${blocks}`,
      "other.ts": "export const other = 1;\n",
    });
    const otherKeeps = (blocks: string, edit: (files: Record<string, string>) => void): boolean => {
      const files = setup(blocks);
      const before = printsOf(files)("other.ts");
      edit(files);
      return printsOf(files)("other.ts") === before;
    };
    const editHelper = (files: Record<string, string>): void => {
      files["helper.ts"] = helper.replace("return 1;", 'return "one";');
    };
    const editBlocks = (files: Record<string, string>): void => {
      files["setup.ts"] = (files["setup.ts"] ?? "").replace("appName", "appTitle");
    };
    // Names only of the blocks and of the global scope: an edit under the module stays there.
    const contained = [
      "declare global {",
      "  interface AppConfig { name: string }",
      "  interface Window { appName: string; config: AppConfig; ready: Promise<void> }",
      "}",
      "",
    ].join("\n");
    expect(otherKeeps(contained, editHelper)).toBe(true);
    expect(otherKeeps(contained, editBlocks)).toBe(false);
    // A block that names an import, or a local of the module: as before, the whole component.
    const local = "declare global {\n  interface Window { appName: typeof ready }\n}\n";
    expect(otherKeeps(local, editHelper)).toBe(false);
    const imported = "declare global {\n  interface Window { appName: typeof helper }\n}\n";
    expect(otherKeeps(imported, editHelper)).toBe(false);
    const importType =
      'declare global {\n  interface Window { appName: import("./helper.js").Never }\n}\n';
    expect(otherKeeps(importType, editHelper)).toBe(false);
  });

  it("reads a module's augmentations before the program is bound, as the CLI computes them", () => {
    const files = {
      "setup.ts": [
        "export const ready = 1;",
        "declare global {",
        "  interface Window { ready: Promise<void> }",
        "}",
        "",
      ].join("\n"),
      "other.ts": "export const other = 1;\n",
    };
    expect(printsOf(files, OPTIONS, false)("other.ts")).toBe(printsOf(files)("other.ts"));
  });

  it("keeps the whole component of a module augmentation of an own module, and of a script", () => {
    const augmented = {
      "store.ts": "export interface Store { a: number }\n",
      "augment.ts":
        'import "./store.js";\nexport {};\ndeclare module "./store.js" {\n  interface Store { appName: string }\n}\n',
      "other.ts": "export const other = 1;\n",
    };
    const before = printsOf(augmented)("other.ts");
    const after = printsOf({
      ...augmented,
      "store.ts": "export interface Store { a: string }\n",
    })("other.ts");
    expect(after).not.toBe(before);
    const script = {
      "globals.ts": "declare var appName: string;\nconst note = 1;\n",
      "other.ts": "export const other = 1;\n",
    };
    // A file with no import or export is a script only when the options say so.
    const legacy = { ...OPTIONS, moduleDetection: ts.ModuleDetectionKind.Legacy };
    const scriptBefore = printsOf(script, legacy)("other.ts");
    const scriptAfter = printsOf(
      {
        ...script,
        "globals.ts": script["globals.ts"].replace("1", "2"),
      },
      legacy,
    )("other.ts");
    expect(scriptAfter).not.toBe(scriptBefore);
  });

  it("is the whole text of a declaration file or a script", () => {
    const source = (name: string, text: string): ts.SourceFile =>
      ts.createSourceFile(name, text, ts.ScriptTarget.ES2022);
    expect(shapeText(source("/x/a.d.ts", "export declare const a: 1;"))).toBeUndefined();
    expect(shapeText(source("/x/a.ts", "const a = 1;"))).toBeUndefined();
    expect(shapeText(source("/x/a.js", "export const a = 1;"))).toBeUndefined();
  });
});
