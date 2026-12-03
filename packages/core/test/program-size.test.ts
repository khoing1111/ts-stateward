import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { programSize } from "../src/backend/program-size.js";
import { fixturePath } from "./fixture-path.js";

function parsed(tsconfig: string): ts.ParsedCommandLine {
  const config = ts.getParsedCommandLineOfConfigFile(
    tsconfig,
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
        throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
      },
    },
  );
  if (config === undefined) throw new Error(`cannot read ${tsconfig}`);
  return config;
}

/** The files and text of the program TypeScript builds. */
function built(config: ts.ParsedCommandLine): { files: number; chars: number } {
  const program = ts.createProgram({ rootNames: config.fileNames, options: config.options });
  const files = program.getSourceFiles();
  return { files: files.length, chars: files.reduce((sum, file) => sum + file.text.length, 0) };
}

describe("the size of a program, found without building it", () => {
  const projects = [
    fixturePath("probe/tsconfig.json"),
    fixturePath("deps/tsconfig.json"),
    fixturePath("solution/tsconfig.app.json"),
    fixturePath("monorepo/packages/a/tsconfig.json"),
    // React's types from node_modules, found by the automatic `@types` and the JSX runtime.
    path.resolve(fixturePath("."), "../../../cli/test/fixtures/fix/tsconfig.json"),
  ];
  for (const tsconfig of projects) {
    it(`counts the files and text TypeScript loads for ${path.relative(fixturePath("."), tsconfig)}`, () => {
      const config = parsed(tsconfig);
      const size = programSize(config, config.fileNames, new Map());
      expect({ files: size.files, chars: size.chars }).toEqual(built(config));
      expect(size.ownFiles).toBe(config.fileNames.length);
      const ownText = config.fileNames.reduce(
        (sum, file) => sum + (ts.sys.readFile(file)?.length ?? 0),
        0,
      );
      expect(size.ownChars).toBe(ownText);
    });
  }

  it("reads unsaved text instead of the file", () => {
    const config = parsed(fixturePath("probe/tsconfig.json"));
    const [first] = config.fileNames;
    if (first === undefined) throw new Error("the probe fixture has files");
    const before = programSize(config, [], new Map()).chars;
    const after = programSize(config, [], new Map([[first, "x"]])).chars;
    expect(after).toBeLessThan(before);
  });

  it("counts code without comments and white space, templates included", () => {
    const config = parsed(fixturePath("probe/tsconfig.json"));
    const [first] = config.fileNames;
    if (first === undefined) throw new Error("the probe fixture has files");
    const code = (text: string): number =>
      programSize(config, [], new Map([[first, text]])).codeChars;
    const bare = "const a = `x ${b} y`;\nconst c = `z ${d} w`;\n";
    const commented =
      "const a = `x ${ { b }.b } y`;   // a comment that is not code at all\n\n" +
      "/** Documentation. */\nconst c = `z ${d} w`;\n";
    // The same code, with an object literal's braces inside the first substitution.
    expect(code(commented) - code(bare)).toBe("{b}.".length);
  });
});
