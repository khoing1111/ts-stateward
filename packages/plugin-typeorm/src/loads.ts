// Entities a function loads and keeps in a variable: `const user = await users.findOneBy({ id })`,
// a list from `find`, and each element of that list in a `for … of` loop or an array callback.
// The rules that follow a loaded entity to its changes, its relation reads and its loops start here.
import ts from "@stateward/core/typescript";
import type { FileContext } from "@stateward/core";
import { isConst, typeormCall, unwrapped } from "./typeorm.js";
import type { TypeormCall } from "./typeorm.js";

/** The array methods whose callback receives each element. */
const ELEMENT_CALLBACKS: ReadonlySet<string> = new Set([
  "map",
  "flatMap",
  "forEach",
  "filter",
  "find",
  "some",
  "every",
]);

/** A call that loads entities: on a repository, an entity manager, or a query builder. */
export type Load = {
  call: ts.CallExpression;
  found: TypeormCall;
  /** `findOneBy`, `getOne` */
  method: string;
  via: "repository" | "manager" | "builder";
  /** It returns a list. */
  many: boolean;
};

/** A variable that holds what a load returned, or one element of a loaded list. */
export type Loaded = {
  id: string;
  name: string;
  binding: ts.Identifier;
  load: Load;
  /** The list this is an element of, when it is one. */
  list: Loaded | undefined;
  /** The function the load is in: where the value and its list are followed. */
  scope: ts.Node;
  /** Where the variable can be read: the function, or the loop or callback of an element. */
  visible: ts.Node;
};

/** The load an expression is, after `await` and parentheses; undefined for anything else. */
export function loadOf(ctx: FileContext, expression: ts.Expression): Load | undefined {
  const bare = unwrapped(expression);
  if (!ts.isCallExpression(bare)) return undefined;
  const found = typeormCall(ctx, bare);
  const fact = found?.fact;
  if (found === undefined || fact?.effect !== "load") return undefined;
  if (fact.returns !== "entity" && fact.returns !== "entities") return undefined;
  const many = fact.returns === "entities";
  const method = found.method;
  // The loads whose options the rules read: a `find` method's options or `where`, and a select
  // builder's chain. `preload`, `findByIds` and the tree methods load what their own rules say
  // (a tree's `findTrees` loads `children`), which the rules here do not read.
  if ((found.kind === "repository" || found.kind === "manager") && fact.argument !== undefined) {
    return { call: bare, found, method, via: found.kind, many };
  }
  if (found.owner === "SelectQueryBuilder")
    return { call: bare, found, method, via: "builder", many };
  return undefined;
}

/** The nearest function, or the file. */
export function scopeOf(node: ts.Node): ts.Node {
  return ts.findAncestor(node.parent, ts.isFunctionLike) ?? node.getSourceFile();
}

/** The symbol id of an identifier, when TypeScript resolves it. */
export function idOf(ctx: FileContext, node: ts.Node): string | undefined {
  return ts.isIdentifier(node) ? ctx.types.symbolAt(node)?.id : undefined;
}

/** Whether a `let` is given another value anywhere in its scope. */
function isReassigned(ctx: FileContext, declaration: ts.VariableDeclaration, id: string): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
      idOf(ctx, unwrapped(node.left)) === id
    ) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(scopeOf(declaration));
  return found;
}

/** The identifier a `for (const x of list)` binds, when it binds one name. */
function forOfBinding(statement: ts.ForOfStatement): ts.Identifier | undefined {
  const initializer = statement.initializer;
  if (!ts.isVariableDeclarationList(initializer)) return undefined;
  const [declaration] = initializer.declarations;
  return declaration !== undefined && ts.isIdentifier(declaration.name)
    ? declaration.name
    : undefined;
}

/** The first parameter of a callback written in the call, when it is one name. */
export function callbackBinding(argument: ts.Expression | undefined): ts.Identifier | undefined {
  const fn = argument === undefined ? undefined : unwrapped(argument);
  if (fn === undefined || (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn))) {
    return undefined;
  }
  const first = fn.parameters[0];
  return first !== undefined && ts.isIdentifier(first.name) ? first.name : undefined;
}

/** The loaded values of a file, in source order: the variables first, then the elements. */
export function loadedValues(ctx: FileContext): Loaded[] {
  const values: Loaded[] = [];
  const byId = new Map<string, Loaded>();
  const declarations = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined
    ) {
      const load = loadOf(ctx, node.initializer);
      const id = idOf(ctx, node.name);
      if (
        load !== undefined &&
        id !== undefined &&
        (isConst(node) || !isReassigned(ctx, node, id))
      ) {
        const loaded: Loaded = {
          id,
          name: node.name.text,
          binding: node.name,
          load,
          list: undefined,
          scope: scopeOf(node),
          visible: scopeOf(node),
        };
        values.push(loaded);
        byId.set(id, loaded);
      }
    }
    ts.forEachChild(node, declarations);
  };
  declarations(ctx.sourceFile);
  const elements = (node: ts.Node): void => {
    let list: ts.Expression | undefined;
    let binding: ts.Identifier | undefined;
    if (ts.isForOfStatement(node)) {
      list = node.expression;
      binding = forOfBinding(node);
    } else if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ELEMENT_CALLBACKS.has(node.expression.name.text)
    ) {
      list = node.expression.expression;
      binding = callbackBinding(node.arguments[0]);
    }
    const listId = list === undefined ? undefined : idOf(ctx, unwrapped(list));
    const of = listId === undefined ? undefined : byId.get(listId);
    const id = binding === undefined ? undefined : idOf(ctx, binding);
    if (of?.load.many === true && binding !== undefined && id !== undefined) {
      values.push({
        id,
        name: binding.text,
        binding,
        load: of.load,
        list: of,
        scope: of.scope,
        visible: node,
      });
    }
    ts.forEachChild(node, elements);
  };
  elements(ctx.sourceFile);
  return values;
}
