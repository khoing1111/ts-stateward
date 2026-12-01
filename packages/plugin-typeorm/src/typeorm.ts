import ts from "@stateward/core/typescript";
import { codeOnOneLine, packageVersionOf, versionSatisfies } from "@stateward/core";
import type { Location, PackageVersionRead, TypeQueries, Unread } from "@stateward/core";
import { CLASSES, CLASS_NAMES, VERSION_RULES, methodFact } from "./facts.js";
import type { ClassKind, MethodFact } from "./facts.js";

/** What a name in the code is declared as: a TypeORM export, a project declaration, or neither. */
export type Declared =
  | {
      kind: "typeorm";
      name: string;
      /** The class a method is declared in (`Repository` for `find`); undefined for a function. */
      owner: string | undefined;
    }
  | { kind: "own"; node: ts.Node; id: string; name: string }
  /** Declared in another package or the platform: code the pack does not read. */
  | { kind: "library" }
  /** Nothing TypeScript resolves (`any`, a missing import). */
  | { kind: "unknown" };

/** The class or interface a declaration sits in (`QueryRunner` is an interface), by name. */
function ownerClass(node: ts.Node): string | undefined {
  const parent = node.parent;
  if (ts.isClassDeclaration(parent)) return parent.name?.text;
  return ts.isInterfaceDeclaration(parent) ? parent.name.text : undefined;
}

/** What `node` (an identifier, or the name of a property access) is declared as. */
export function declaredAs(types: TypeQueries, node: ts.Node): Declared {
  const symbol = types.symbolAt(node);
  if (symbol === undefined) return { kind: "unknown" };
  const declaration = types.declarationOf(symbol);
  if (declaration === undefined) return { kind: "unknown" };
  if (types.isOwnFile(declaration.file)) {
    return { kind: "own", node: declaration.node, id: symbol.id, name: symbol.name };
  }
  return types.packageOf(declaration.file) === "typeorm"
    ? { kind: "typeorm", name: symbol.name, owner: ownerClass(declaration.node) }
    : { kind: "library" };
}

/** A call of a method declared in TypeORM: `users.find(…)` is `find` of `Repository`. */
export type TypeormCall = {
  call: ts.CallExpression;
  receiver: ts.Expression;
  method: string;
  /** The class or interface the method is declared in: `Repository` for `find`. */
  owner: string | undefined;
  /** What the owner is, from the facts table; undefined for a class the table does not hold. */
  kind: ClassKind | undefined;
  /**
   * The method's fact; undefined when the table does not hold it, or the project's TypeORM version
   * does not have it (`absent`): "not checked", never a guess.
   */
  fact: MethodFact | undefined;
  /** Why the version the project runs has no such method, when it has none. */
  absent: string | undefined;
};

/** What a rule reads a call with: its types, and its file (the version of TypeORM it runs). */
export type CallContext = { readonly types: TypeQueries; readonly file: string };

/**
 * Why the project's TypeORM version has no such method (`since`/`until` of the facts table), or
 * undefined when it has it. A version that is not known keeps the method: its declaration resolves
 * in the types the project compiles against.
 */
function absentIn(file: string, name: string, fact: MethodFact): string | undefined {
  if (fact.since === undefined && fact.until === undefined) return undefined;
  const version = typeormVersionOf(file);
  if (fact.since !== undefined && versionSatisfies(version, `<${fact.since}`) === true) {
    return `\`${name}\` was added in TypeORM ${fact.since}`;
  }
  if (fact.until !== undefined && versionSatisfies(version, `>=${fact.until}`) === true) {
    return `\`${name}\` was removed in TypeORM ${fact.until}`;
  }
  return undefined;
}

/**
 * The call as a TypeORM method call on a relational receiver, or undefined when its method is not
 * declared in TypeORM, or its receiver is a MongoDB repository or manager: MongoDB code gets no
 * SQL rule. The receiver's class is read from its type (`UserRepository extends
 * MongoRepository<User>`, `this` in such a class, or the `Repository<User> & { … }` of `extend`),
 * since a MongoDB repository inherits `save` from `Repository`.
 */
export function typeormCall(ctx: CallContext, call: ts.CallExpression): TypeormCall | undefined {
  const callee = call.expression;
  if (!ts.isPropertyAccessExpression(callee)) return undefined;
  const found = declaredAs(ctx.types, callee.name);
  if (found.kind !== "typeorm") return undefined;
  const ownerFact = found.owner === undefined ? undefined : CLASSES[found.owner];
  if (ownerFact !== undefined && !ownerFact.relational) return undefined;
  if (ownerFact?.kind === "repository" || ownerFact?.kind === "manager") {
    const base = ctx.types.genericBaseOf(callee.expression, "typeorm", CLASS_NAMES);
    const receiverFact = base === undefined ? undefined : CLASSES[base.name];
    if (receiverFact !== undefined && !receiverFact.relational) return undefined;
  }
  const fact = methodFact(found.owner, found.name);
  const absent = fact === undefined ? undefined : absentIn(ctx.file, found.name, fact);
  return {
    call,
    receiver: callee.expression,
    method: found.name,
    owner: found.owner,
    kind: ownerFact?.kind,
    fact: absent === undefined ? fact : undefined,
    absent,
  };
}

/** Whether a call's method is declared in an entity manager: its methods take the entity first. */
export function onManager(found: TypeormCall): boolean {
  return found.kind === "manager";
}

/** Whether a call is on a repository or an entity manager. */
export function onRepositoryOrManager(found: TypeormCall): boolean {
  return found.kind === "repository" || found.kind === "manager";
}

/** The argument of a call that holds its find options or its `where`, as the table says. */
export function heldArgument(
  found: TypeormCall,
): { node: ts.Expression; holds: "options" | "where" } | undefined {
  const argument = found.fact?.argument;
  if (argument === undefined) return undefined;
  const node = found.call.arguments[argument.index + (onManager(found) ? 1 : 0)];
  return node === undefined ? undefined : { node, holds: argument.holds };
}

/**
 * The entity class a repository, a query builder or a value typed by one holds, read from the type
 * argument's symbol: `User` for `Repository<User>`, `class UserRepository extends Repository<User>`
 * or `SelectQueryBuilder<User>`. `other` when the argument is not a class (an interface, a type
 * parameter); undefined when the type is not a TypeORM class.
 */
export function entityTypeOf(
  types: TypeQueries,
  node: ts.Node,
):
  | { kind: "class"; declaration: ts.ClassDeclaration; name: string }
  | { kind: "other"; text: string }
  | undefined {
  const base = types.genericBaseOf(node, "typeorm", CLASS_NAMES);
  const [first] = base?.typeArguments ?? [];
  if (first === undefined) return undefined;
  return first.kind === "class"
    ? { kind: "class", declaration: first.declaration, name: first.name }
    : first;
}

/** The entity class of the project a repository or a query builder holds; undefined otherwise. */
export function entityClassOfType(
  types: TypeQueries,
  node: ts.Node,
): ts.ClassDeclaration | undefined {
  const found = entityTypeOf(types, node);
  if (found?.kind !== "class") return undefined;
  return types.isOwnFile(found.declaration.getSourceFile().fileName)
    ? found.declaration
    : undefined;
}

/** The entity name a repository or a query builder holds, for messages; undefined when unread. */
export function entityNameOfType(types: TypeQueries, node: ts.Node): string | undefined {
  const found = entityTypeOf(types, node);
  return found?.kind === "class" ? found.name : undefined;
}

/** Whether `node` names the TypeORM export `name` (`Column`, `DataSource`). */
export function isTypeorm(types: TypeQueries, node: ts.Node, names: ReadonlySet<string>): boolean {
  const found = declaredAs(types, node);
  return found.kind === "typeorm" && found.owner === undefined && names.has(found.name);
}

/** The node that names what a call or `new` calls: `Column` in `Column()`, `X` in `orm.X()`. */
export function calleeName(expression: ts.Expression): ts.Node {
  return ts.isPropertyAccessExpression(expression) ? expression.name : expression;
}

/** The text of a string literal (or a template without substitutions), else undefined. */
export function literalText(node: ts.Node | undefined): string | undefined {
  if (node === undefined) return undefined;
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)
    ? node.text
    : undefined;
}

/** The node without parentheses, `as`, `satisfies`, `!` and `await`. */
export function unwrapped(node: ts.Expression): ts.Expression {
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isAwaitExpression(node)
  ) {
    return unwrapped(node.expression);
  }
  return node;
}

/** Whether a variable declaration is a `const`. */
export function isConst(node: ts.VariableDeclaration): boolean {
  const list = node.parent;
  return ts.isVariableDeclarationList(list) && (list.flags & ts.NodeFlags.Const) !== 0;
}

/**
 * The object literal `node` is, or that a `const` of the project it names holds: the options in
 * `new DataSource(options)`. Undefined for anything else.
 */
export function objectLiteralOf(
  types: TypeQueries,
  node: ts.Expression,
): ts.ObjectLiteralExpression | undefined {
  const bare = unwrapped(node);
  if (ts.isObjectLiteralExpression(bare)) return bare;
  if (!ts.isIdentifier(bare)) return undefined;
  const found = declaredAs(types, bare);
  if (found.kind !== "own" || !ts.isVariableDeclaration(found.node) || !isConst(found.node)) {
    return undefined;
  }
  const initializer = found.node.initializer;
  if (initializer === undefined) return undefined;
  const value = unwrapped(initializer);
  return ts.isObjectLiteralExpression(value) ? value : undefined;
}

/** The property `name` of an object literal, written as `name: value`; undefined when absent. */
export function propertyOf(
  object: ts.ObjectLiteralExpression,
  name: string,
): ts.PropertyAssignment | undefined {
  for (const property of object.properties) {
    if (!ts.isPropertyAssignment(property)) continue;
    const key = property.name;
    if ((ts.isIdentifier(key) || ts.isStringLiteral(key)) && key.text === name) return property;
  }
  return undefined;
}

export function locationOf(node: ts.Node, file: string): Location {
  return { file, start: node.getStart(), end: node.getEnd() };
}

/** The code of a node on one line; a chain broken before its dots reads `a.b().c()`. */
export function oneLine(node: ts.Node): string {
  return codeOnOneLine(node.getText());
}

/** How long a line of a fix's code example may be, with its indent of 4 spaces. */
const EXAMPLE_LINE = 100;

/**
 * A fix line (`action`, then `rest`) followed by its code, one line each, as a fix's example shows
 * it; the code goes on the fix line after `action` instead when a line is too long for the example.
 */
export function withExample(action: string, code: readonly string[], rest = ""): string {
  const lines = code.map((one) => `    ${one}`);
  return lines.length <= 4 && lines.every((one) => one.length <= EXAMPLE_LINE)
    ? [`${action}${rest}`, ...lines].join("\n")
    : `${action}: ${code.map((one) => `\`${one}\``).join(", ")}${rest}`;
}

/** The TypeORM version a file's project runs (core's shared reader), or why it is not known. */
export function typeormVersionOf(file: string): PackageVersionRead {
  return packageVersionOf({ file }, "typeorm");
}

/**
 * Which `find` API a file runs: before 0.3, whose `find` methods also take an id or the
 * conditions first (`legacy`), or 0.3 and later (`current`). Unread when the version is not known:
 * a call whose reading depends on it is then "not checked", never read as either.
 */
export function findApiOf(file: string): "legacy" | "current" | Unread {
  const before = versionSatisfies(typeormVersionOf(file), VERSION_RULES.legacyFind.range);
  return typeof before === "object" ? before : before ? "legacy" : "current";
}

/** The keys that make an object the options of a 0.2 `find` (`FindOptionsUtils.isFindManyOptions`). */
const FIND_OPTION_KEYS: ReadonlySet<string> = new Set([
  "select",
  "where",
  "relations",
  "join",
  "order",
  "cache",
  "lock",
  "loadRelationIds",
  "loadEagerRelations",
  "withDeleted",
  "transaction",
  "skip",
  "take",
]);

/**
 * What the first argument of a TypeORM 0.2 `findOne(…)` or `find(…)` is: an id (a string or a
 * number), the options, or the conditions, which the options may follow as the next argument.
 * Read from `EntityManager.findOne` in 0.2.24: an object with none of the option keys is the
 * conditions, and an id, `undefined` or `null` is not an object.
 */
export function legacyArgument(
  types: TypeQueries,
  argument: ts.Expression,
): "id" | "options" | "conditions" | "unread" {
  const object = objectLiteralOf(types, argument);
  if (object !== undefined) {
    const isOptions = object.properties.some((property) => {
      const name = property.name;
      return (
        name !== undefined &&
        (ts.isIdentifier(name) || ts.isStringLiteral(name)) &&
        FIND_OPTION_KEYS.has(name.text)
      );
    });
    return isOptions ? "options" : "conditions";
  }
  if (types.isErrorType(argument)) return "unread";
  return types.isPrimitive(argument) ? "id" : "unread";
}

/** How a message names an entity: its class name in code quotes, or "the entity" when it has none. */
export function entityText(name: string | undefined): string {
  return name === undefined || name === "the entity" ? "the entity" : `\`${name}\``;
}
