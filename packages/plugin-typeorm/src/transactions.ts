// What a file says about transactions, as JSON: the transactions it starts and what runs in each,
// and for each function of the project the queries it runs and the project functions it calls, so
// the check can follow a call from a transaction into another file.
import ts from "@stateward/core/typescript";
import type { FileContext, Location } from "@stateward/core";
import { isSelect } from "./sql.js";
import {
  declaredAs,
  entityNameOfType,
  isConst,
  locationOf,
  oneLine,
  typeormCall,
  unwrapped,
} from "./typeorm.js";
import type { TypeormCall } from "./typeorm.js";

/** The classes whose methods run a query on the connection they belong to. */
export type QueryClass = "repository" | "manager" | "data-source";

/**
 * Where a receiver's connection comes from: the transaction's manager (`tx`), the global one
 * (`global`: an injected repository, `dataSource.manager`, a module-level data source), the
 * function's parameter at an index (decided by its caller), or a place the pack cannot read.
 */
export type Source =
  { kind: "tx" } | { kind: "global" } | { kind: "param"; index: number } | { kind: "unknown" };

/**
 * Whether a query only reads, or may write; `unread` when the facts table does not hold the
 * method, or the SQL of `query()` cannot be read.
 */
export type Access = "read" | "write" | "unread";

/** A query through a repository, a manager or a data source. */
export type Query = {
  location: Location;
  /** `this.users.save(…)` */
  text: string;
  /** The receiver as written: `this.users`. */
  receiver: string;
  /** What it calls: `save`. */
  method: string;
  of: QueryClass;
  /** The entity class of a `Repository<User>`, by its name; null for another receiver. */
  entity: string | null;
  source: Source;
  access: Access;
  /** Why the access is not read, after "not checked: …: "; null when it is. */
  accessWhy: string | null;
};

/** A call of a project function: its id (null when its code cannot be read) and its arguments. */
export type Call = {
  location: Location;
  /** `this.audit.record(…)` */
  text: string;
  /** The function's name: `record`. */
  name: string;
  callee: string | null;
  args: Source[];
  /** The arguments as written, on one line. */
  argTexts: string[];
};

export type FunctionSummary = { id: string; queries: Query[]; calls: Call[] };

/** A transaction: the callback of `transaction(…)`, or `startTransaction()` up to its commit. */
export type Transaction = {
  location: Location;
  line: number;
  /** How the code names the transaction's manager: `manager`, `queryRunner.manager`. */
  manager: string;
  queries: Query[];
  calls: Call[];
};

export type Summary = {
  functions: FunctionSummary[];
  transactions: Transaction[];
  /** Transactions whose work the pack cannot read: a callback it cannot follow. */
  unread: { message: string; hint: string; location: Location }[];
};

/** What the receivers of a walk are compared with. */
type Scope = {
  /** The parameter the transaction's callback receives its manager in. */
  txManager: ts.Node | undefined;
  /** The declaration of the query runner a `startTransaction()` region runs on. */
  queryRunner: ts.Node | undefined;
  /** The function whose parameters are `param` sources. */
  fn: ts.SignatureDeclaration | undefined;
};

const NO_SCOPE: Scope = { txManager: undefined, queryRunner: undefined, fn: undefined };
const UNKNOWN: Source = { kind: "unknown" };
const MAX_DEPTH = 8;

function rootIsThis(node: ts.Expression): boolean {
  let current = unwrapped(node);
  while (ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current)) {
    current = unwrapped(current.expression);
  }
  return current.kind === ts.SyntaxKind.ThisKeyword;
}

function isModuleLevel(node: ts.VariableDeclaration): boolean {
  const statement = node.parent.parent;
  return ts.isVariableStatement(statement) && ts.isSourceFile(statement.parent);
}

function identifierSource(
  ctx: FileContext,
  node: ts.Identifier,
  scope: Scope,
  depth: number,
): Source {
  const found = declaredAs(ctx.types, node);
  if (found.kind !== "own") return UNKNOWN;
  const declaration = found.node;
  if (declaration === scope.txManager) return { kind: "tx" };
  if (ts.isParameter(declaration)) {
    const index = scope.fn?.parameters.indexOf(declaration) ?? -1;
    return index >= 0 ? { kind: "param", index } : UNKNOWN;
  }
  if (!ts.isVariableDeclaration(declaration)) return UNKNOWN;
  if (isModuleLevel(declaration)) return { kind: "global" };
  if (!isConst(declaration) || declaration.initializer === undefined) return UNKNOWN;
  return sourceOf(ctx, declaration.initializer, scope, depth + 1);
}

/** Where the connection of a receiver comes from. */
export function sourceOf(
  ctx: FileContext,
  expression: ts.Expression,
  scope: Scope,
  depth = 0,
): Source {
  if (depth > MAX_DEPTH) return UNKNOWN;
  const node = unwrapped(expression);
  if (ts.isIdentifier(node)) return identifierSource(ctx, node, scope, depth);
  if (ts.isPropertyAccessExpression(node)) {
    const target = unwrapped(node.expression);
    if (node.name.text === "manager") {
      if (ts.isIdentifier(target) && scope.queryRunner !== undefined) {
        const found = declaredAs(ctx.types, target);
        if (found.kind === "own" && found.node === scope.queryRunner) return { kind: "tx" };
      }
      return sourceOf(ctx, target, scope, depth + 1);
    }
    // A field of the class: an injected repository, data source or manager.
    return rootIsThis(node) ? { kind: "global" } : UNKNOWN;
  }
  // `manager.getRepository(User)`: a repository on its receiver's connection (the facts table).
  if (ts.isCallExpression(node)) {
    const found = typeormCall(ctx, node);
    if (found?.fact?.returns === "repository")
      return sourceOf(ctx, found.receiver, scope, depth + 1);
  }
  return UNKNOWN;
}

/** The query class of a TypeORM call's owner: a repository, a manager or a data source. */
function queryClassOf(found: TypeormCall): QueryClass | undefined {
  if (found.kind === "repository" || found.kind === "manager") return found.kind;
  return found.kind === "data-source" ? "data-source" : undefined;
}

/**
 * The query a TypeORM call runs, or undefined when it runs none on its receiver's connection. A
 * method the facts table does not hold is a query whose access is not known.
 */
function queryOf(ctx: FileContext, found: TypeormCall, scope: Scope): Query | undefined {
  const of = queryClassOf(found);
  if (of === undefined) return undefined;
  const effect = found.fact?.effect;
  if (effect === "none" || effect === "transaction") return undefined;
  const receiver = oneLine(found.receiver);
  const access = accessOf(ctx, found);
  return {
    location: locationOf(found.call, ctx.file),
    text: `${receiver}.${found.method}(…)`,
    receiver,
    method: found.method,
    of,
    entity: of === "repository" ? (entityNameOfType(ctx.types, found.receiver) ?? null) : null,
    source: sourceOf(ctx, found.receiver, scope),
    access,
    accessWhy:
      access !== "unread"
        ? null
        : found.fact === undefined
          ? (found.absent ?? `stateward's TypeORM facts do not hold \`${found.method}\``)
          : found.fact.effect === "raw"
            ? "its SQL is not read"
            : "its query builder chain is not read",
  };
}

/** The TypeORM calls made on what a call returns, in order: `where`, `getMany` after `createQueryBuilder()`. */
function chainAfter(ctx: FileContext, call: ts.CallExpression): TypeormCall[] {
  const calls: TypeormCall[] = [];
  let current: ts.Node = call;
  for (;;) {
    const access = current.parent;
    if (!ts.isPropertyAccessExpression(access) || access.expression !== current) return calls;
    const next = access.parent;
    if (!ts.isCallExpression(next) || next.expression !== access) return calls;
    // A call that is not TypeORM's (`.then(…)` on what `getMany()` returns) ends the chain.
    const found = typeormCall(ctx, next);
    if (found === undefined) return calls;
    calls.push(found);
    current = next;
  }
}

const READS: ReadonlySet<string> = new Set(["load", "count", "exists", "aggregate"]);

/**
 * Whether a query only reads, from the facts table: a load, a count, a test for a row or an
 * aggregate reads; a query builder reads when its chain runs a read and turns into no write;
 * `query()` reads when its SQL is a `SELECT`. A method the table does not hold, or a chain or SQL
 * that cannot be read, is `unread`: never a write by default.
 */
function accessOf(ctx: FileContext, found: TypeormCall): Access {
  const effect = found.fact?.effect;
  if (effect === undefined) return "unread";
  if (effect === "raw") {
    const select = isSelect(ctx, found.call.arguments[0]);
    return select === "unread" ? "unread" : select ? "read" : "write";
  }
  if (effect === "builder") {
    const chain = chainAfter(ctx, found.call);
    if (chain.some((one) => one.fact?.effect === "write" || isWriteStart(one))) return "write";
    if (chain.some((one) => one.fact === undefined)) return "unread";
    const runs = chain.some(
      (one) => one.fact !== undefined && (READS.has(one.fact.effect) || one.fact.effect === "raw"),
    );
    return runs ? "read" : "unread";
  }
  return READS.has(effect) ? "read" : "write";
}

function isWriteStart(found: TypeormCall): boolean {
  return found.fact?.step?.kind === "write";
}

/** Whether a call is `transaction(…)` on a manager or a data source. */
function isTransactionCall(found: TypeormCall): boolean {
  if (found.method !== "transaction") return false;
  const of = queryClassOf(found);
  return of === "manager" || of === "data-source";
}

/**
 * What a call's callee is: a function of the project with a body (by id), code of a package
 * (not followed), or project code without a body to read (an interface method, a parameter).
 */
type Callee = { kind: "function"; id: string } | { kind: "library" } | { kind: "unread" };

function calleeOf(ctx: FileContext, node: ts.Node): Callee {
  const found = declaredAs(ctx.types, node);
  if (found.kind === "library" || found.kind === "typeorm") return { kind: "library" };
  if (found.kind === "unknown") return { kind: "unread" };
  const declaration = found.node;
  const hasBody =
    ((ts.isFunctionDeclaration(declaration) || ts.isMethodDeclaration(declaration)) &&
      declaration.body !== undefined) ||
    ((ts.isVariableDeclaration(declaration) || ts.isPropertyDeclaration(declaration)) &&
      declaration.initializer !== undefined &&
      isFunctionValue(declaration.initializer));
  return hasBody ? { kind: "function", id: found.id } : { kind: "unread" };
}

function isFunctionValue(node: ts.Expression): node is ts.ArrowFunction | ts.FunctionExpression {
  const bare = unwrapped(node);
  return ts.isArrowFunction(bare) || ts.isFunctionExpression(bare);
}

/**
 * A function the walk leaves to its own summary: a declaration, a method, a class, or a function
 * stored in a variable or a field. A callback written as an argument runs in the walk's place.
 */
function isOwnFunction(node: ts.Node): boolean {
  if (
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isClassLike(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isAccessor(node)
  ) {
    return true;
  }
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
    const parent = node.parent;
    return ts.isVariableDeclaration(parent) || ts.isPropertyDeclaration(parent);
  }
  return false;
}

function callOf(ctx: FileContext, call: ts.CallExpression, scope: Scope): Call | undefined {
  const callee = call.expression;
  const nameNode = ts.isPropertyAccessExpression(callee) ? callee.name : callee;
  const found = calleeOf(ctx, nameNode);
  if (found.kind === "library") return undefined;
  return {
    location: locationOf(call, ctx.file),
    text: `${oneLine(callee)}(…)`,
    name: nameNode.getText(),
    callee: found.kind === "function" ? found.id : null,
    args: call.arguments.map((argument) => sourceOf(ctx, argument, scope)),
    argTexts: call.arguments.map((argument) => oneLine(argument)),
  };
}

type Items = { queries: Query[]; calls: Call[] };

/** A part of the code the walk leaves out: a transaction region inside a function. */
type Range = { start: number; end: number };

/** The queries and project calls under `root`, in source order, up to offset `end`. */
function walkItems(
  ctx: FileContext,
  roots: readonly ts.Node[],
  scope: Scope,
  limits: { end: number; skip: readonly Range[] },
): Items {
  const items: Items = { queries: [], calls: [] };
  const visit = (node: ts.Node): void => {
    if (node.getStart() >= limits.end) return;
    if (limits.skip.some((range) => node.getStart() >= range.start && node.getEnd() <= range.end)) {
      return;
    }
    if (isOwnFunction(node)) return;
    if (ts.isCallExpression(node)) {
      const found = typeormCall(ctx, node);
      // A transaction inside is another transaction, read on its own.
      if (found !== undefined && isTransactionCall(found)) return;
      if (found !== undefined) {
        const query = queryOf(ctx, found, scope);
        if (query !== undefined) items.queries.push(query);
      } else {
        const call = callOf(ctx, node, scope);
        if (call !== undefined) items.calls.push(call);
      }
    }
    ts.forEachChild(node, visit);
  };
  for (const root of roots) visit(root);
  return items;
}

function lineOf(ctx: FileContext, node: ts.Node): number {
  return ctx.sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1;
}

const NO_LIMITS = { end: Number.POSITIVE_INFINITY, skip: [] };

/** The transaction a `transaction(…)` call runs: its callback, written inline or a function. */
function callbackTransaction(ctx: FileContext, found: TypeormCall, out: Summary): void {
  const callback = found.call.arguments[found.call.arguments.length - 1];
  if (callback === undefined) return;
  const line = lineOf(ctx, found.call);
  const location = locationOf(found.call, ctx.file);
  const fn = unwrapped(callback);
  if (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) {
    const first = fn.parameters[0];
    const scope: Scope = { ...NO_SCOPE, txManager: first };
    const manager =
      first !== undefined && ts.isIdentifier(first.name) ? first.name.text : "manager";
    const items = walkItems(ctx, [fn.body], scope, NO_LIMITS);
    out.transactions.push({ location, line, manager, ...items });
    return;
  }
  const callee = calleeOf(ctx, ts.isPropertyAccessExpression(fn) ? fn.name : fn);
  if (callee.kind === "function") {
    out.transactions.push({
      location,
      line,
      manager: "manager",
      queries: [],
      calls: [
        {
          location: locationOf(fn, ctx.file),
          text: `${oneLine(fn)}(…)`,
          name: oneLine(fn),
          callee: callee.id,
          args: [{ kind: "tx" }],
          argTexts: ["manager"],
        },
      ],
    });
    return;
  }
  out.unread.push({
    message: `not checked: whether queries escape the transaction started at line ${String(line)}: its callback cannot be read`,
    hint: "write the callback in the call: `transaction(async (manager) => …)`",
    location: locationOf(fn, ctx.file),
  });
}

/** The offset of the first `commitTransaction()` or `rollbackTransaction()` on the runner. */
function regionEnd(ctx: FileContext, statements: readonly ts.Statement[], runner: ts.Node): number {
  let end = Number.POSITIVE_INFINITY;
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const found = typeormCall(ctx, node);
      const target = found === undefined ? undefined : unwrapped(found.receiver);
      if (
        found !== undefined &&
        (found.method === "commitTransaction" || found.method === "rollbackTransaction") &&
        target !== undefined &&
        ts.isIdentifier(target)
      ) {
        const declared = declaredAs(ctx.types, target);
        if (declared.kind === "own" && declared.node === runner)
          end = Math.min(end, node.getStart());
      }
    }
    ts.forEachChild(node, visit);
  };
  for (const statement of statements) visit(statement);
  return end;
}

/**
 * The region of a `queryRunner.startTransaction()`: the statements after it in its block, up to
 * the first commit or rollback on the same runner.
 */
function runnerTransaction(ctx: FileContext, found: TypeormCall, out: Summary): Range | undefined {
  const runner = unwrapped(found.receiver);
  if (!ts.isIdentifier(runner)) return undefined;
  const declared = declaredAs(ctx.types, runner);
  if (declared.kind !== "own") return undefined;
  let statement: ts.Node = found.call;
  // Every node has a source file above it, so the walk ends there at the latest.
  while (!ts.isBlock(statement.parent) && !ts.isSourceFile(statement.parent)) {
    statement = statement.parent;
  }
  const block = statement.parent;
  if (!ts.isBlock(block) || !ts.isStatement(statement)) return undefined;
  const after = block.statements.slice(block.statements.indexOf(statement) + 1);
  const end = regionEnd(ctx, after, declared.node);
  const scope: Scope = { ...NO_SCOPE, queryRunner: declared.node };
  const items = walkItems(ctx, after, scope, { end, skip: [] });
  out.transactions.push({
    location: locationOf(found.call, ctx.file),
    line: lineOf(ctx, found.call),
    manager: `${runner.text}.manager`,
    ...items,
  });
  return { start: found.call.getEnd(), end: Number.isFinite(end) ? end : block.getEnd() };
}

/** The body and the name of a function the summary lists. */
function functionOf(
  node: ts.Node,
): { name: ts.Node; fn: ts.SignatureDeclaration; body: ts.Node } | undefined {
  if ((ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) && node.body !== undefined) {
    return node.name === undefined ? undefined : { name: node.name, fn: node, body: node.body };
  }
  if (
    (ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) &&
    node.initializer !== undefined
  ) {
    const value = unwrapped(node.initializer);
    if (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) {
      return { name: node.name, fn: value, body: value.body };
    }
  }
  return undefined;
}

export function summarize(ctx: FileContext): Summary | undefined {
  const out: Summary = { functions: [], transactions: [], unread: [] };
  const regions: Range[] = [];
  const findTransactions = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const found = typeormCall(ctx, node);
      if (found !== undefined && isTransactionCall(found)) callbackTransaction(ctx, found, out);
      else if (found?.method === "startTransaction" && found.owner === "QueryRunner") {
        const range = runnerTransaction(ctx, found, out);
        if (range !== undefined) regions.push(range);
      }
    }
    ts.forEachChild(node, findTransactions);
  };
  findTransactions(ctx.sourceFile);
  const findFunctions = (node: ts.Node): void => {
    const found = functionOf(node);
    if (found !== undefined) {
      const symbol = ctx.types.symbolAt(found.name);
      if (symbol !== undefined) {
        const scope: Scope = { ...NO_SCOPE, fn: found.fn };
        const items = walkItems(ctx, [found.body], scope, {
          end: Number.POSITIVE_INFINITY,
          skip: regions,
        });
        if (items.queries.length > 0 || items.calls.length > 0) {
          out.functions.push({ id: symbol.id, ...items });
        }
      }
    }
    ts.forEachChild(node, findFunctions);
  };
  findFunctions(ctx.sourceFile);
  const empty =
    out.functions.length === 0 && out.transactions.length === 0 && out.unread.length === 0;
  return empty ? undefined : out;
}
