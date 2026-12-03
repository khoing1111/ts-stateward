import path from "node:path";
import ts from "typescript";

/**
 * How large a project's program will be, found without building it: the files TypeScript would
 * load and their text. What a memory budget plans from (`memory-plan.ts`): parsing and binding a
 * program grows with its text, and the plan must be known before the parse, which on a large
 * project is most of the memory.
 */
export type ProgramSize = {
  /** Every file the program would load: roots, what they import, libraries and type packages. */
  readonly files: number;
  /** Their text, in characters. */
  readonly chars: number;
  /**
   * Their code, in characters: the text without comments and white space. What parsing costs
   * follows: a library's declaration files are often mostly documentation comments, which
   * TypeScript skips.
   */
  readonly codeChars: number;
  /** The project's own files, the ones stateward checks. */
  readonly ownFiles: number;
  /** Their text, in characters: what the rules and the type checker work through. */
  readonly ownChars: number;
};

const JS_EXTENSIONS: readonly string[] = [
  ts.Extension.Js,
  ts.Extension.Jsx,
  ts.Extension.Mjs,
  ts.Extension.Cjs,
];

/** Whether TypeScript reads a resolved file into the program (it skips package JavaScript, as tsc does by default). */
function loaded(resolved: ts.ResolvedModuleFull, options: ts.CompilerOptions): boolean {
  if (resolved.isExternalLibraryImport === true && JS_EXTENSIONS.includes(resolved.extension)) {
    return (options.maxNodeModuleJsDepth ?? 0) > 0;
  }
  if (resolved.resolvedFileName.endsWith(".json")) return options.resolveJsonModule === true;
  return true;
}

/** The `jsx-runtime` module a JSX file imports without saying so (`jsx: react-jsx`). */
function jsxRuntime(options: ts.CompilerOptions): string | undefined {
  if (options.jsx === ts.JsxEmit.ReactJSX)
    return `${options.jsxImportSource ?? "react"}/jsx-runtime`;
  if (options.jsx === ts.JsxEmit.ReactJSXDev) {
    return `${options.jsxImportSource ?? "react"}/jsx-dev-runtime`;
  }
  return undefined;
}

const EXPORTS = /^\s*export\b/m;

const scanner = ts.createScanner(ts.ScriptTarget.Latest, true);

/**
 * The characters of `text`'s tokens: its text without comments and white space. Without a parser
 * the scanner reads the `}` that closes a template's substitution as a brace, so the braces are
 * counted here to read the rest of the template as one (a regular expression is still read as
 * division: an estimate).
 */
function codeLength(text: string): number {
  scanner.setText(text);
  let length = 0;
  /** For each open `{` or `${`: whether it is a template's substitution. */
  const open: boolean[] = [];
  for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scanner.scan()) {
    if (kind === ts.SyntaxKind.OpenBraceToken) open.push(false);
    else if (kind === ts.SyntaxKind.TemplateHead) open.push(true);
    else if (kind === ts.SyntaxKind.CloseBraceToken && open.pop() === true) {
      if (scanner.reScanTemplateToken(false) === ts.SyntaxKind.TemplateMiddle) open.push(true);
    }
    length += scanner.getTokenEnd() - scanner.getTokenStart();
  }
  scanner.setText(undefined);
  return length;
}

/**
 * Whether TypeScript treats the file as a module (or `isolatedModules` makes it act as one): it
 * imports or exports, or module detection is forced, or it is JSX under the automatic runtime.
 * From the text, without parsing: a line that starts with `export` counts.
 */
function isModule(
  file: string,
  text: string,
  found: ts.PreProcessedFileInfo,
  options: ts.CompilerOptions,
): boolean {
  if (options.isolatedModules === true) return true;
  if (options.moduleDetection === ts.ModuleDetectionKind.Force) return true;
  if (found.importedFiles.length > 0 || EXPORTS.test(text)) return true;
  return (
    (file.endsWith(ts.Extension.Tsx) || file.endsWith(ts.Extension.Jsx)) &&
    (options.jsx === ts.JsxEmit.ReactJSX || options.jsx === ts.JsxEmit.ReactJSXDev)
  );
}

/**
 * Walks the files a program of `parsed` would load, from its roots, the default libraries and the
 * automatic type packages, following each file's imports, references and `lib` references as
 * TypeScript resolves them. Each file's text is scanned for those (`ts.preProcessFile`), not
 * parsed, so nothing large is kept. An estimate: what TypeScript adds beyond these (an import
 * helper library, a module only a type query names) is left out.
 */
export function programSize(
  parsed: ts.ParsedCommandLine,
  own: readonly string[],
  overlays: ReadonlyMap<string, string>,
): ProgramSize {
  const { options } = parsed;
  const base = ts.createCompilerHost(options, true);
  const host: ts.ModuleResolutionHost = {
    fileExists: (file) => overlays.has(file) || base.fileExists(file),
    readFile: (file) => overlays.get(file) ?? base.readFile(file),
    realpath: (file) => base.realpath?.(file) ?? file,
    directoryExists: (dir) => base.directoryExists?.(dir) ?? true,
    getCurrentDirectory: () => base.getCurrentDirectory(),
    getDirectories: (dir) => base.getDirectories?.(dir) ?? [],
  };
  const resolutionCache = ts.createModuleResolutionCache(
    base.getCurrentDirectory(),
    (name) => base.getCanonicalFileName(name),
    options,
  );
  const libFolder = path.dirname(ts.getDefaultLibFilePath(options));
  const seen = new Set<string>();
  const queue: string[] = [];
  const add = (file: string | undefined): void => {
    if (file === undefined) return;
    const name = file.replaceAll("\\", "/");
    if (seen.has(name)) return;
    seen.add(name);
    queue.push(name);
  };
  const addLib = (name: string): void => {
    add(path.join(libFolder, name.startsWith("lib.") ? name : `lib.${name.toLowerCase()}.d.ts`));
  };
  const resolveModule = (name: string, from: string): void => {
    const { resolvedModule } = ts.resolveModuleName(name, from, options, host, resolutionCache);
    if (resolvedModule !== undefined && loaded(resolvedModule, options)) {
      add(resolvedModule.resolvedFileName);
    }
  };
  const resolveTypes = (name: string, from: string): void => {
    const { resolvedTypeReferenceDirective } = ts.resolveTypeReferenceDirective(
      name,
      from,
      options,
      host,
    );
    add(resolvedTypeReferenceDirective?.resolvedFileName);
  };

  for (const root of parsed.fileNames) add(root);
  if (options.noLib !== true) {
    if (options.lib === undefined) addLib(ts.getDefaultLibFileName(options));
    else for (const lib of options.lib) addLib(lib);
  }
  const inferred = path.join(base.getCurrentDirectory(), "__inferred type names__.ts");
  for (const name of ts.getAutomaticTypeDirectiveNames(options, host)) resolveTypes(name, inferred);
  const runtime = jsxRuntime(options);
  const implicitImports = [
    ...(runtime === undefined ? [] : [runtime]),
    ...(options.importHelpers === true ? ["tslib"] : []),
  ];

  const owned = new Set(own.map((file) => file.replaceAll("\\", "/")));
  let files = 0;
  let chars = 0;
  let codeChars = 0;
  let ownChars = 0;
  // The queue grows while it is read: an array's iterator reads its length at every step.
  for (const next of queue) {
    const text = host.readFile(next);
    if (text === undefined) continue;
    files += 1;
    chars += text.length;
    codeChars += codeLength(text);
    if (owned.has(next)) ownChars += text.length;
    if (next.endsWith(ts.Extension.Json)) continue;
    const isJs = JS_EXTENSIONS.some((extension) => next.endsWith(extension));
    const found = ts.preProcessFile(text, true, isJs);
    for (const imported of found.importedFiles) resolveModule(imported.fileName, next);
    for (const reference of found.referencedFiles) {
      add(path.resolve(path.dirname(next), reference.fileName));
    }
    for (const types of found.typeReferenceDirectives) resolveTypes(types.fileName, next);
    for (const lib of found.libReferenceDirectives) addLib(lib.fileName);
    // TypeScript adds these imports to a module that is not a declaration file.
    if (!next.endsWith(".d.ts") && isModule(next, text, found, options)) {
      for (const implicit of implicitImports) resolveModule(implicit, next);
    }
  }
  return { files, chars, codeChars, ownFiles: own.length, ownChars };
}
