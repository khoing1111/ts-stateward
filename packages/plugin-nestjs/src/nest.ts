import ts from "@stateward/core/typescript";
import { codeOnOneLine, followBounded, packageVersionOf, versionMajor } from "@stateward/core";
import type { Location, TypeQueries, Unread } from "@stateward/core";
import { RXJS_OPERATORS } from "./facts.js";
import type { RxjsEffect } from "./facts.js";

/** The packages whose declarations the pack reads, resolved by declaration, never by name. */
export type NestPackage =
  | "@nestjs/common"
  | "@nestjs/core"
  | "@nestjs/platform-express"
  | "@nestjs/mapped-types"
  | "@nestjs/swagger"
  | "@nestjs/passport"
  | "@nestjs/config"
  | "@nestjs/schedule"
  | "@nestjs/websockets"
  | "@nestjs/bull"
  | "@nestjs/bullmq"
  | "@nestjs/graphql"
  | "class-validator"
  | "class-transformer"
  | "typeorm";

/** What a name in the code is declared as: its package and exported name, or a project declaration. */
export type Declared =
  | { kind: "package"; package: NestPackage; name: string }
  | { kind: "own"; node: ts.Node; name: string }
  | { kind: "unknown" };

const PACKAGES: ReadonlySet<string> = new Set<NestPackage>([
  "@nestjs/common",
  "@nestjs/core",
  "@nestjs/platform-express",
  "@nestjs/mapped-types",
  "@nestjs/swagger",
  "@nestjs/passport",
  "@nestjs/config",
  "@nestjs/schedule",
  "@nestjs/websockets",
  "@nestjs/bull",
  "@nestjs/bullmq",
  "@nestjs/graphql",
  "class-validator",
  "class-transformer",
  "typeorm",
]);

function isNestPackage(name: string): name is NestPackage {
  return PACKAGES.has(name);
}

/** What `node` (an identifier, or the name of a property access) is declared as. */
export function declaredAs(types: TypeQueries, node: ts.Node): Declared {
  const symbol = types.symbolAt(node);
  if (symbol === undefined) return { kind: "unknown" };
  const declaration = types.declarationOf(symbol);
  if (declaration === undefined) return { kind: "unknown" };
  if (types.isOwnFile(declaration.file)) {
    return { kind: "own", node: declaration.node, name: symbol.name };
  }
  const owner = types.packageOf(declaration.file);
  return owner !== undefined && isNestPackage(owner)
    ? { kind: "package", package: owner, name: symbol.name }
    : { kind: "unknown" };
}

const importsRead = new WeakMap<TypeQueries, boolean>();

/**
 * Whether a file imports a name declared in one of the packages the pack reads, followed through
 * the project's own re-exports (a barrel): the pack reads such files, and no other.
 */
export function importsNest(types: TypeQueries, file: ts.SourceFile): boolean {
  const known = importsRead.get(types);
  if (known !== undefined) return known;
  let found = false;
  for (const statement of file.statements) {
    if (found) break;
    if (!ts.isImportDeclaration(statement) || statement.importClause === undefined) continue;
    const clause = statement.importClause;
    const names: ts.Node[] = [];
    if (clause.name !== undefined) names.push(clause.name);
    const bindings = clause.namedBindings;
    if (bindings !== undefined && ts.isNamespaceImport(bindings)) names.push(bindings.name);
    if (bindings !== undefined && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) names.push(element.name);
    }
    found = names.some((name) => {
      if (ts.isNamespaceImport(name.parent)) {
        const owner = moduleOwner(types, statement);
        return owner !== undefined && isNestPackage(owner);
      }
      return declaredAs(types, name).kind === "package";
    });
  }
  importsRead.set(types, found);
  return found;
}

/** The package a module specifier names when it is a bare package name (`@nestjs/common`). */
function moduleOwner(types: TypeQueries, statement: ts.ImportDeclaration): string | undefined {
  const specifier = statement.moduleSpecifier;
  if (!ts.isStringLiteral(specifier)) return undefined;
  const symbol = types.symbolAt(specifier);
  const declaration = symbol === undefined ? undefined : types.declarationOf(symbol);
  return declaration === undefined ? undefined : types.packageOf(declaration.file);
}

/** Where any name is declared: a package (any, by its name), the project, or nowhere found. */
export type Origin =
  /** `declaration`: what a `facts` key resolves to when it names this (`factLineOf`). */
  | { kind: "package"; package: string; name: string; declaration: ts.Node }
  | { kind: "own"; node: ts.Node; name: string }
  | { kind: "unknown"; name: string };

/** Where `node` is declared, for packages the pack does not read too. */
export function originOf(types: TypeQueries, node: ts.Node): Origin {
  const symbol = types.symbolAt(node);
  if (symbol === undefined) return { kind: "unknown", name: node.getText() };
  const declaration = types.declarationOf(symbol);
  if (declaration === undefined) return { kind: "unknown", name: symbol.name };
  if (types.isOwnFile(declaration.file)) {
    return { kind: "own", node: declaration.node, name: symbol.name };
  }
  const owner = types.packageOf(declaration.file);
  return owner === undefined
    ? { kind: "unknown", name: symbol.name }
    : { kind: "package", package: owner, name: symbol.name, declaration: declaration.node };
}

/** Whether `node` names `name` of `pkg` (`Controller` from `@nestjs/common`). */
export function isFrom(
  types: TypeQueries,
  node: ts.Node,
  pkg: NestPackage,
  names: ReadonlySet<string>,
): string | undefined {
  const found = declaredAs(types, node);
  return found.kind === "package" && found.package === pkg && names.has(found.name)
    ? found.name
    : undefined;
}

/**
 * Whether `name` (the member name of `app.close()`) is the method `method` of Nest's application
 * (`INestApplication`, or `INestApplicationContext` it extends), by where the method is declared:
 * a project class with a `close` of its own is not it.
 */
export function isAppMethod(types: TypeQueries, name: ts.Node, method: string): boolean {
  const symbol = types.symbolAt(name);
  if (symbol?.name !== method) return false;
  const declaration = types.declarationOf(symbol);
  const owner = declaration?.node.parent;
  return (
    declaration !== undefined &&
    owner !== undefined &&
    types.packageOf(declaration.file) === "@nestjs/common" &&
    ts.isInterfaceDeclaration(owner) &&
    (owner.name.text === "INestApplication" || owner.name.text === "INestApplicationContext")
  );
}

/** Where a node is, for a finding. */
export function locationOf(node: ts.Node): Location {
  return { file: node.getSourceFile().fileName, start: node.getStart(), end: node.getEnd() };
}

/** A node's code on one line (`codeOnOneLine`): `z.object({ … })`, not `z .object`. */
export function oneLine(node: ts.Node): string {
  return codeOnOneLine(node.getText());
}

/** The node that names what a call or `new` calls: `Get` in `Get()`, `X` in `common.X()`. */
export function calleeName(expression: ts.Expression): ts.Node {
  return ts.isPropertyAccessExpression(expression) ? expression.name : expression;
}

/** The decorator's call (`@Get("x")`), or undefined for a decorator that is not called (`@D`). */
export function decoratorCall(decorator: ts.Decorator): ts.CallExpression | undefined {
  return ts.isCallExpression(decorator.expression) ? decorator.expression : undefined;
}

/** The text of a string literal (or a template without substitutions), else undefined. */
export function literalText(node: ts.Node | undefined): string | undefined {
  if (node === undefined) return undefined;
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)
    ? node.text
    : undefined;
}

/** The node without parentheses, `as`, `satisfies` and `!`. */
export function unwrapped(node: ts.Expression): ts.Expression {
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node)
  ) {
    return unwrapped(node.expression);
  }
  return node;
}

/**
 * The value a `const` holds when `node` names one declared with an initializer in the project:
 * `options` in `new ValidationPipe(options)`. Undefined for anything else.
 */
export function constValue(types: TypeQueries, node: ts.Expression): ts.Expression | undefined {
  const bare = unwrapped(node);
  if (!ts.isIdentifier(bare)) return undefined;
  const found = declaredAs(types, bare);
  if (found.kind !== "own" || !ts.isVariableDeclaration(found.node)) return undefined;
  const list = found.node.parent;
  if (!ts.isVariableDeclarationList(list) || (list.flags & ts.NodeFlags.Const) === 0) {
    return undefined;
  }
  return found.node.initializer === undefined ? undefined : unwrapped(found.node.initializer);
}

/** The Nest major version a file's project runs, and where it was read; or why it is not known. */
export type NestVersion =
  { kind: "known"; major: number; from: "installed" | "lockfile" | "declared" } | Unread;

/**
 * The Nest major a file runs under, from `@nestjs/common` by core's shared version reader: the
 * installed copy or a lockfile entry, else the declared range when all its versions share one
 * major. Unread otherwise: the pack never takes the latest major for an unknown one.
 */
export function nestVersionOf(file: string): NestVersion {
  const read = packageVersionOf({ file }, "@nestjs/common");
  const major = versionMajor(read);
  if (typeof major === "object") return major;
  return { kind: "known", major, from: read.kind === "exact" ? read.from : "declared" };
}

/**
 * A class and the project classes it extends, nearest first, and the base where the project's
 * classes end: a package's class, a call (`AuthGuard("jwt")`), or nothing.
 */
export type ClassChain = { classes: ts.ClassDeclaration[]; base: ts.Expression | undefined };

/** How many classes of the project the pack follows up an `extends` chain. */
const CLASS_LIMIT = 8;

/** A class's `extends` chain through the project, by core's bounded follow; unread past its limit. */
export function classChainOf(
  types: TypeQueries,
  node: ts.ClassDeclaration,
): { kind: "done"; value: ClassChain } | Unread {
  const classes: ts.ClassDeclaration[] = [];
  return followBounded<ts.ClassDeclaration, ClassChain>(
    node,
    (at) => {
      classes.push(at);
      const written = at.heritageClauses?.find(
        (clause) => clause.token === ts.SyntaxKind.ExtendsKeyword,
      )?.types[0]?.expression;
      if (written === undefined) return { kind: "done", value: { classes, base: undefined } };
      const base = unwrapped(written);
      const found = declaredAs(types, ts.isPropertyAccessExpression(base) ? base.name : base);
      return found.kind === "own" && ts.isClassDeclaration(found.node)
        ? { kind: "next", next: found.node }
        : { kind: "done", value: { classes, base } };
    },
    { limit: CLASS_LIMIT, noun: "base classes", location: locationOf(node.name ?? node) },
  );
}

/**
 * What an rxjs operator does, as the NestJS docs state it (`RXJS_OPERATORS`); undefined for any
 * other operator. The caller reads it for the versions whose docs state it
 * (`RXJS_OPERATORS_STATED`).
 */
export function rxjsEffect(types: TypeQueries, node: ts.Node): RxjsEffect | undefined {
  const origin = originOf(types, node);
  if (origin.kind !== "package" || origin.package !== "rxjs") return undefined;
  return Object.hasOwn(RXJS_OPERATORS, origin.name) ? RXJS_OPERATORS[origin.name] : undefined;
}
