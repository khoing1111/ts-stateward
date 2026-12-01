import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import picomatch from "picomatch";
import ts from "typescript";

/**
 * The test files a project's own test runner names, read from its config as data: Jest's
 * `testMatch` and `testRegex` (`jest.config.*`, the `jest` key of `package.json`, or the file a
 * `package.json` script passes to `jest --config`), and Vitest's `test.include`
 * (`vitest.config.*`, `vite.config.*`, or the file a script passes to `vitest --config`). A config
 * file that is code is read where its values are written as literals; a value it computes is not
 * read, and the file is named in `unread` (`stateward coverage` says so), as is a `package.json`
 * whose script gives a config stateward cannot read.
 */
export type TestRunnerFiles = {
  /** Whether an absolute file path is a test file by one of the configs read. */
  readonly matches: (file: string) => boolean;
  /** The config files, absolute, that hold test-file settings stateward could not read. */
  readonly unread: readonly string[];
};

const JEST_FILES = ["jest.config.ts", "jest.config.mts", "jest.config.cts", "jest.config.js"]
  .concat(["jest.config.mjs", "jest.config.cjs", "jest.config.json"])
  .map((name) => ({ name, runner: "jest" as const }));
const VITEST_FILES = ["vitest.config", "vite.config"]
  .flatMap((base) => ["ts", "mts", "cts", "js", "mjs", "cjs"].map((ext) => `${base}.${ext}`))
  .map((name) => ({ name, runner: "vitest" as const }));

type Runner = "jest" | "vitest";

/** What one config file says: globs relative to `root`, regular expressions, and whether all of it was read. */
type Read = {
  readonly root: string;
  readonly globs: readonly string[];
  readonly regexes: readonly RegExp[];
  readonly complete: boolean;
};

/** A value read from a config: a literal, or `unread` when the code computes it. */
type Literal =
  | { readonly kind: "string"; readonly value: string }
  | { readonly kind: "strings"; readonly values: readonly string[]; readonly complete: boolean }
  | { readonly kind: "object"; readonly node: ts.ObjectLiteralExpression }
  | { readonly kind: "unread" };

/** How many `const` names a value is followed through before it counts as computed. */
const FOLLOW_LIMIT = 5;

/** The test files the test-runner configs in each of `dirs` name (see `TestRunnerFiles`). */
export function testRunnerFiles(dirs: readonly string[]): TestRunnerFiles {
  const reads: Read[] = [];
  const unread: string[] = [];
  const seen = new Set<string>();
  const readFile = (file: string, runner: Runner): void => {
    if (seen.has(file)) return;
    seen.add(file);
    const read = readConfigFile(file, runner);
    if (read === undefined) return;
    reads.push(read);
    if (!read.complete) unread.push(file);
  };
  for (const dir of [...new Set(dirs.map((entry) => path.resolve(entry)))]) {
    for (const { name, runner } of [...JEST_FILES, ...VITEST_FILES]) {
      const file = path.join(dir, name);
      if (existsSync(file)) readFile(file, runner);
    }
    const manifestFile = path.join(dir, "package.json");
    const manifest = readManifest(manifestFile);
    if (manifest === undefined) continue;
    const jest = manifestJest(manifest, dir);
    if (jest !== undefined) reads.push(jest);
    for (const named of scriptConfigs(manifest)) {
      if (named.kind === "unread") {
        unread.push(manifestFile);
      } else if (named.kind === "inline") {
        reads.push(jestFromJson(named.config, dir));
      } else {
        const file = path.resolve(dir, named.file);
        if (CONFIG_EXTENSION.test(file) && existsSync(file)) readFile(file, named.runner);
        else unread.push(file);
      }
    }
  }
  const matchers = reads.map((read) => {
    const globs = read.globs.length === 0 ? () => false : picomatch([...read.globs], { dot: true });
    return (file: string): boolean => {
      const relative = path.relative(read.root, file);
      if (relative.startsWith("..") || path.isAbsolute(relative)) return false;
      const posix = relative.split(path.sep).join("/");
      const absolute = file.split(path.sep).join("/");
      return globs(posix) || read.regexes.some((regex) => regex.test(absolute));
    };
  });
  return {
    matches: (file) => matchers.some((matches) => matches(file)),
    unread: [...new Set(unread)].sort(),
  };
}

function readManifest(file: string): Record<string, unknown> | undefined {
  if (!existsSync(file)) return undefined;
  let manifest: unknown;
  try {
    manifest = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    // A package.json that is not JSON names no tests; TypeScript and npm report it.
    return undefined;
  }
  return isRecord(manifest) ? manifest : undefined;
}

function manifestJest(manifest: Record<string, unknown>, dir: string): Read | undefined {
  return isRecord(manifest.jest) ? jestFromJson(manifest.jest, dir) : undefined;
}

/** The config files stateward reads by their extension: JSON, and JavaScript or TypeScript. */
const CONFIG_EXTENSION = /\.(?:json|[cm]?[jt]s)$/;

/** A config a `package.json` script gives its runner: a file, inline JSON, or one not readable. */
type ScriptConfig =
  | { readonly kind: "file"; readonly file: string; readonly runner: Runner }
  | { readonly kind: "inline"; readonly config: Record<string, unknown> }
  | { readonly kind: "unread" };

/**
 * The configs the `package.json` scripts pass to `jest` or `vitest` with `--config` or `-c`, run
 * directly or through `yarn`, `npx`, `pnpm` (`exec`) or `npm exec`. The scripts are read as text,
 * never run; a config written with a shell variable or a substitution is `unread`.
 */
function scriptConfigs(manifest: Record<string, unknown>): ScriptConfig[] {
  if (!isRecord(manifest.scripts)) return [];
  const found: ScriptConfig[] = [];
  for (const script of Object.values(manifest.scripts)) {
    if (typeof script !== "string") continue;
    for (const command of script.split(/&&|\|\||[;|&\n]/)) {
      const words = shellWords(command);
      if (words === undefined) {
        if (/\b(?:jest|vitest)\b/.test(command)) found.push({ kind: "unread" });
        continue;
      }
      const runner = runnerOf(words);
      if (runner === undefined) continue;
      const config = configArgument(runner.args);
      if (config === undefined) continue;
      found.push(scriptConfig(config, runner.runner));
    }
  }
  return found;
}

function scriptConfig(value: string, runner: Runner): ScriptConfig {
  if (/[$`*?]/.test(value) || value === "") return { kind: "unread" };
  if (value.startsWith("{")) {
    // Jest takes the config itself as JSON in place of a path.
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      return { kind: "unread" };
    }
    return runner === "jest" && isRecord(parsed)
      ? { kind: "inline", config: parsed }
      : { kind: "unread" };
  }
  return { kind: "file", file: value, runner };
}

/**
 * The words of one shell command, quotes taken out; undefined when a quote is left open or the
 * command holds a substitution (`$(…)`), which only running it would tell.
 */
function shellWords(command: string): string[] | undefined {
  if (command.includes("$(")) return undefined;
  const words: string[] = [];
  let current: string | undefined;
  let quote: string | undefined;
  for (const char of command) {
    if (quote !== undefined) {
      if (char === quote) quote = undefined;
      else current = (current ?? "") + char;
    } else if (char === '"' || char === "'") {
      quote = char;
      current ??= "";
    } else if (/\s/.test(char)) {
      if (current !== undefined) words.push(current);
      current = undefined;
    } else {
      current = (current ?? "") + char;
    }
  }
  if (quote !== undefined) return undefined;
  if (current !== undefined) words.push(current);
  return words;
}

/** The runner a command starts and its arguments, past environment settings and package runners. */
function runnerOf(words: readonly string[]): { runner: Runner; args: string[] } | undefined {
  let rest = [...words];
  while (rest[0] !== undefined && /^[A-Za-z_]\w*=/.test(rest[0])) rest = rest.slice(1);
  const [first, second] = rest;
  if (first === "yarn") rest = rest.slice(second === "run" || second === "exec" ? 2 : 1);
  else if (first === "pnpm") rest = rest.slice(second === "exec" || second === "run" ? 2 : 1);
  else if (first === "npm" && second === "exec") rest = rest.slice(2);
  else if (first === "npx") rest = rest.slice(1);
  if (first === "npx" || first === "npm") {
    while (rest[0]?.startsWith("-") === true) {
      rest = rest.slice(rest[0] === "-p" || rest[0] === "--package" ? 2 : 1);
    }
  }
  const [program, ...args] = rest;
  if (program === undefined) return undefined;
  const name = program.split("/").pop();
  if (name === "jest") return { runner: "jest", args };
  if (name === "vitest") return { runner: "vitest", args };
  return undefined;
}

/** The value of `--config <value>`, `--config=<value>` or `-c <value>`. */
function configArgument(args: readonly string[]): string | undefined {
  for (const [index, arg] of args.entries()) {
    if (arg === "--config" || arg === "-c") return args[index + 1] ?? "";
    if (arg.startsWith("--config=")) return arg.slice("--config=".length);
  }
  return undefined;
}

function readConfigFile(file: string, runner: Runner): Read | undefined {
  const dir = path.dirname(file);
  const text = readFileSync(file, "utf8");
  if (file.endsWith(".json")) {
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      return { root: dir, globs: [], regexes: [], complete: false };
    }
    return isRecord(value) ? jestFromJson(value, dir) : undefined;
  }
  const sourceFile = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false);
  const exported = exportedValue(sourceFile);
  const config =
    exported === undefined ? { kind: "unread" as const } : literalOf(exported, sourceFile);
  if (config.kind !== "object") {
    // A config that is computed is not read; Vite's names tests only under a `test` key.
    return runner === "vitest" && !namesProperty(sourceFile, "test")
      ? undefined
      : { root: dir, globs: [], regexes: [], complete: false };
  }
  return runner === "jest"
    ? jestFromObject(config.node, sourceFile, dir)
    : vitestFromObject(config.node, sourceFile, dir);
}

function jestFromJson(config: Record<string, unknown>, dir: string): Read {
  const rootDir = typeof config.rootDir === "string" ? path.resolve(dir, config.rootDir) : dir;
  const globs = stringsOf(config.testMatch);
  const patterns = stringsOf(config.testRegex);
  const regexes = (patterns ?? []).flatMap((pattern) => regexOf(pattern) ?? []);
  const complete =
    globs !== undefined && regexes.length === patterns?.length && config.projects === undefined;
  return {
    root: rootDir,
    globs: (globs ?? []).map((glob) => rootRelative(glob, rootDir)),
    regexes,
    complete,
  };
}

function jestFromObject(
  node: ts.ObjectLiteralExpression,
  sourceFile: ts.SourceFile,
  dir: string,
): Read {
  const props = propertiesOf(node, sourceFile);
  const root = props.get("rootDir");
  const rootDir = root?.kind === "string" ? path.resolve(dir, root.value) : dir;
  const testMatch = listOf(props.get("testMatch"));
  const testRegex = listOf(props.get("testRegex"));
  const regexes = testRegex.values.flatMap((pattern) => regexOf(pattern) ?? []);
  return {
    root: rootDir,
    globs: testMatch.values.map((glob) => rootRelative(glob, rootDir)),
    regexes,
    complete:
      props.complete &&
      (root === undefined || root.kind === "string") &&
      testMatch.complete &&
      testRegex.complete &&
      regexes.length === testRegex.values.length &&
      !props.has("projects"),
  };
}

function vitestFromObject(
  node: ts.ObjectLiteralExpression,
  sourceFile: ts.SourceFile,
  dir: string,
): Read | undefined {
  const props = propertiesOf(node, sourceFile);
  const test = props.get("test");
  if (test === undefined) {
    return props.complete ? undefined : { root: dir, globs: [], regexes: [], complete: false };
  }
  if (test.kind !== "object") return { root: dir, globs: [], regexes: [], complete: false };
  const testProps = propertiesOf(test.node, sourceFile);
  const include = listOf(testProps.get("include"));
  const root = testProps.get("root") ?? props.get("root");
  const rootDir = root?.kind === "string" ? path.resolve(dir, root.value) : dir;
  return {
    root: rootDir,
    globs: include.values.map((glob) => glob.replace(/^\.\//, "")),
    regexes: [],
    complete:
      props.complete &&
      testProps.complete &&
      include.complete &&
      (root === undefined || root.kind === "string") &&
      !testProps.has("projects") &&
      !testProps.has("workspace"),
  };
}

/** A Jest glob with `<rootDir>` taken out, relative to the root it names. */
function rootRelative(glob: string, rootDir: string): string {
  const replaced = glob.replace(/^<rootDir>\/?/, "");
  if (!path.isAbsolute(replaced)) return replaced.replace(/^\.\//, "");
  return path.relative(rootDir, replaced).split(path.sep).join("/");
}

function regexOf(pattern: string): RegExp | undefined {
  try {
    return new RegExp(pattern);
  } catch {
    // Jest rejects it too; it names no file here.
    return undefined;
  }
}

/** A string or a list of strings; undefined when it is neither, an empty list when it is absent. */
function stringsOf(value: unknown): readonly string[] | undefined {
  if (value === undefined) return [];
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) {
    const list: unknown[] = value;
    const strings = list.filter((entry): entry is string => typeof entry === "string");
    if (strings.length === list.length) return strings;
  }
  return undefined;
}

function listOf(value: Literal | undefined): { values: readonly string[]; complete: boolean } {
  if (value === undefined) return { values: [], complete: true };
  switch (value.kind) {
    case "string":
      return { values: [value.value], complete: true };
    case "strings":
      return { values: value.values, complete: value.complete };
    case "object":
    case "unread":
      return { values: [], complete: false };
    default: {
      const unreachable: never = value;
      return unreachable;
    }
  }
}

/** The properties of an object literal written with plain names, and whether every one was read. */
function propertiesOf(
  node: ts.ObjectLiteralExpression,
  sourceFile: ts.SourceFile,
): {
  get: (name: string) => Literal | undefined;
  has: (name: string) => boolean;
  complete: boolean;
} {
  const values = new Map<string, Literal>();
  let complete = true;
  for (const property of node.properties) {
    if (ts.isPropertyAssignment(property)) {
      const name = propertyName(property.name);
      if (name === undefined) complete = false;
      else values.set(name, literalOf(property.initializer, sourceFile));
    } else if (ts.isShorthandPropertyAssignment(property)) {
      values.set(property.name.text, literalOf(property.name, sourceFile));
    } else if (ts.isSpreadAssignment(property)) {
      // A spread may hold any setting.
      complete = false;
    } else {
      // A method or accessor is not a setting the runner reads as a list.
      complete = false;
    }
  }
  return { get: (name) => values.get(name), has: (name) => values.has(name), complete };
}

function propertyName(name: ts.PropertyName): string | undefined {
  if (
    ts.isIdentifier(name) ||
    ts.isStringLiteral(name) ||
    ts.isNoSubstitutionTemplateLiteral(name)
  ) {
    return name.text;
  }
  return undefined;
}

/** The value an expression writes as a literal, following `const` names of the same file. */
function literalOf(start: ts.Expression, sourceFile: ts.SourceFile, follows = 0): Literal {
  const node = unwrap(start);
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return { kind: "string", value: node.text };
  }
  if (ts.isObjectLiteralExpression(node)) return { kind: "object", node };
  if (ts.isArrayLiteralExpression(node)) {
    const values: string[] = [];
    let complete = true;
    for (const element of node.elements) {
      const value = literalOf(element, sourceFile, follows);
      if (value.kind === "string") values.push(value.value);
      else complete = false;
    }
    return { kind: "strings", values, complete };
  }
  // `defineConfig({ … })`: a helper that takes the config as its one argument and returns it.
  if (ts.isCallExpression(node) && node.arguments.length === 1) {
    const [argument] = node.arguments;
    if (argument !== undefined) {
      const inner = literalOf(argument, sourceFile, follows);
      if (inner.kind === "object") return inner;
    }
    return { kind: "unread" };
  }
  if (ts.isIdentifier(node) && follows < FOLLOW_LIMIT) {
    const initializer = constInitializer(sourceFile, node.text);
    if (initializer !== undefined) return literalOf(initializer, sourceFile, follows + 1);
  }
  return { kind: "unread" };
}

function unwrap(node: ts.Expression): ts.Expression {
  let current = node;
  for (;;) {
    if (
      ts.isParenthesizedExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isNonNullExpression(current) ||
      ts.isTypeAssertionExpression(current)
    ) {
      current = current.expression;
    } else {
      return current;
    }
  }
}

/** The initializer of a top-level `const name = …` of the file. */
function constInitializer(sourceFile: ts.SourceFile, name: string): ts.Expression | undefined {
  for (const statement of sourceFile.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    if ((statement.declarationList.flags & ts.NodeFlags.Const) === 0) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && declaration.name.text === name) {
        return declaration.initializer;
      }
    }
  }
  return undefined;
}

/** What the config file exports: `export default …`, `export = …` or `module.exports = …`. */
function exportedValue(sourceFile: ts.SourceFile): ts.Expression | undefined {
  for (const statement of sourceFile.statements) {
    if (ts.isExportAssignment(statement)) return statement.expression;
    if (
      ts.isExpressionStatement(statement) &&
      ts.isBinaryExpression(statement.expression) &&
      statement.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken
    ) {
      const target = statement.expression.left;
      if (
        ts.isPropertyAccessExpression(target) &&
        ts.isIdentifier(target.expression) &&
        target.expression.text === "module" &&
        target.name.text === "exports"
      ) {
        return statement.expression.right;
      }
    }
  }
  return undefined;
}

/** Whether any object literal of the file has a property named `name`. */
function namesProperty(sourceFile: ts.SourceFile, name: string): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (
      (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) &&
      propertyName(node.name) === name
    ) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
