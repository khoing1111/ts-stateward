/**
 * How a class is named across packs: by the language, never by a library. A class of the project
 * is its declaration's symbol id; a class of the platform (TypeScript's lib, a global in a
 * declaration file) is `builtin:<Name>`; a package's class is `package:<name>#<Class>`, the same
 * from its types, its source and the config. The errors pack's `errors/throws` names classes so,
 * and a pack that reads it names the classes in its own code with `classIdOf`.
 */
import ts from "typescript";
import type { TypeQueries } from "./types.js";

const TS_LIB = /\/typescript\/lib\/lib\.[^/]*\.d\.ts$/;

/** The outermost of nested module declarations (`declare global { namespace X { … } }`). */
function outermostModule(module: ts.ModuleDeclaration): ts.ModuleDeclaration {
  const outer = ts.findAncestor(module.parent, ts.isModuleDeclaration);
  return outer === undefined ? module : outermostModule(outer);
}

/** A declaration of the platform: TypeScript's lib, or a global in a declaration file. */
export function isPlatformDeclaration(node: ts.Node, file: string): boolean {
  if (TS_LIB.test(file)) return true;
  const sourceFile = node.getSourceFile();
  if (!sourceFile.isDeclarationFile) return false;
  const module = ts.findAncestor(node.parent, ts.isModuleDeclaration);
  const enclosing = module === undefined ? undefined : outermostModule(module);
  // `declare module "x"` is a package; `declare global` is the platform; a namespace is what
  // its file is.
  if (enclosing !== undefined && ts.isStringLiteral(enclosing.name)) return false;
  if (enclosing?.name.text === "global") return true;
  return !ts.isExternalModule(sourceFile);
}

/**
 * `axios`, `@tanstack/react-query`, `react` for `@types/react`, `@babel/core` for
 * `@types/babel__core`: the package of a path inside a node_modules folder (either slash).
 * Undefined for a path outside one.
 */
function packageNameIn(file: string): string | undefined {
  const normal = file.replaceAll("\\", "/");
  const at = normal.lastIndexOf("/node_modules/");
  if (at < 0) return undefined;
  const [first = "", second = ""] = normal.slice(at + "/node_modules/".length).split("/");
  const scoped = first.startsWith("@");
  if (first === "" || (scoped && second === "")) return undefined;
  if (first === "@types") return second.includes("__") ? `@${second.replace("__", "/")}` : second;
  return scoped ? `${first}/${second}` : first;
}

/**
 * The package a file outside the project belongs to: by its node_modules folder, or, for a
 * package linked from elsewhere (a workspace package, whose real path has no node_modules), by
 * the name in its package.json.
 */
export function packageNameOf(
  types: Pick<TypeQueries, "packageOf">,
  file: string,
): string | undefined {
  return packageNameIn(file) ?? types.packageOf(file);
}

/**
 * The package a declaration outside the project belongs to: the `declare module "x"` it sits in,
 * by the name it is written with, else its file's package (`packageNameOf`); undefined when
 * neither names one.
 */
export function declaredPackageOf(
  types: Pick<TypeQueries, "packageOf">,
  declaration: { readonly file: string; readonly node: ts.Node },
): string | undefined {
  const module = ts.findAncestor(declaration.node.parent, ts.isModuleDeclaration);
  const outer = module === undefined ? undefined : outermostModule(module);
  return outer !== undefined && ts.isStringLiteral(outer.name)
    ? outer.name.text
    : packageNameOf(types, declaration.file);
}

/**
 * The id of the class a name refers to (`X` in `throw new X()`, `ns.X`, `@Catch(X)`):
 * `builtin:<Name>` for a class of the platform, `package:<name>#<Class>` for a package's class,
 * the symbol id (`SymbolRef.id`) for a class of the project. Undefined when the name resolves to
 * nothing, or to a declaration outside the project whose package is not known.
 */
export function classIdOf(types: TypeQueries, node: ts.Node): string | undefined {
  const name = ts.isPropertyAccessExpression(node)
    ? node.name
    : ts.isQualifiedName(node)
      ? node.right
      : node;
  const symbol = types.symbolAt(name);
  const declaration = symbol === undefined ? undefined : types.declarationOf(symbol);
  if (symbol === undefined || declaration === undefined) return undefined;
  if (types.isOwnFile(declaration.file)) return symbol.id;
  if (isPlatformDeclaration(declaration.node, declaration.file)) return `builtin:${symbol.name}`;
  const owner = declaredPackageOf(types, declaration);
  return owner === undefined ? undefined : `package:${owner}#${symbol.name}`;
}
