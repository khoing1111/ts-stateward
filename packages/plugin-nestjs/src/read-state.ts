// Reads what a provider's methods write that outlives a call (model.ts `StateWrite`): its own
// fields, collections it creates, and module variables. `nestjs/stateful-singleton` reports them
// for the providers Nest keeps as one instance.
import ts from "@stateward/core/typescript";
import type { TypeQueries } from "@stateward/core";
import { declaredAs, locationOf, oneLine, unwrapped } from "./nest.js";
import type { StateWrite } from "./model.js";

/** The guarantee name `Owned<T>` states: a field kept on purpose, such as a shared cache. */
const OWNED = "owned";

/** Hooks that run once, at startup: what they set up is not per-request state. */
const SETUP_HOOKS: ReadonlySet<string> = new Set(["onModuleInit", "onApplicationBootstrap"]);

/** The platform collections, and their methods that change them. */
const COLLECTIONS: ReadonlySet<string> = new Set(["Array", "Map", "Set", "WeakMap", "WeakSet"]);
const MUTATING: ReadonlySet<string> = new Set([
  "push",
  "pop",
  "shift",
  "unshift",
  "splice",
  "sort",
  "reverse",
  "fill",
  "copyWithin",
  "set",
  "delete",
  "clear",
  "add",
]);

/** A field: whether the class creates its value (not injected), and whether it is stated `Owned`. */
type Field = { created: boolean; owned: boolean };

function nameOf(node: ts.PropertyName | ts.BindingName): string | undefined {
  return ts.isIdentifier(node) || ts.isPrivateIdentifier(node) ? node.text : undefined;
}

function isStatic(node: ts.Node): boolean {
  return (
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node) ?? []).some((one) => one.kind === ts.SyntaxKind.StaticKeyword)
  );
}

function statesOwned(types: TypeQueries, node: ts.Node): boolean {
  return types.guaranteesOf(node).includes(OWNED);
}

/** `this.x`: the field name, else undefined. */
function thisField(node: ts.Expression): string | undefined {
  const bare = unwrapped(node);
  return ts.isPropertyAccessExpression(bare) && bare.expression.kind === ts.SyntaxKind.ThisKeyword
    ? nameOf(bare.name)
    : undefined;
}

/** The fields of a class: created by the class, or injected (constructor parameters, decorated). */
function fieldsOf(types: TypeQueries, node: ts.ClassDeclaration): Map<string, Field> {
  const fields = new Map<string, Field>();
  const constructor = node.members.find(ts.isConstructorDeclaration);
  const parameters = new Set<ts.Node>(constructor?.parameters ?? []);
  for (const parameter of constructor?.parameters ?? []) {
    const name = nameOf(parameter.name);
    if (
      name === undefined ||
      !ts.isParameterPropertyDeclaration(parameter, constructor ?? parameter)
    ) {
      continue;
    }
    fields.set(name, {
      created: false,
      owned: statesOwned(types, parameter.type ?? parameter.name),
    });
  }
  for (const member of node.members) {
    if (!ts.isPropertyDeclaration(member) || isStatic(member)) continue;
    const name = nameOf(member.name);
    if (name === undefined) continue;
    const injected = (ts.getDecorators(member) ?? []).length > 0;
    fields.set(name, { created: !injected, owned: statesOwned(types, member.type ?? member.name) });
  }
  // `this.x = x` in the constructor, from a parameter: the field holds what Nest injects.
  const visit = (at: ts.Node): void => {
    if (ts.isBinaryExpression(at) && at.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const name = thisField(at.left);
      const right = unwrapped(at.right);
      const found = ts.isIdentifier(right) ? declaredAs(types, right) : undefined;
      if (name !== undefined && found?.kind === "own" && parameters.has(found.node)) {
        const known = fields.get(name);
        fields.set(name, { created: false, owned: known?.owned ?? false });
      }
    }
    ts.forEachChild(at, visit);
  };
  if (constructor?.body !== undefined) visit(constructor.body);
  return fields;
}

/** A variable declared at the top of a project file: `let`, or any that holds a collection. */
function moduleVariable(
  types: TypeQueries,
  node: ts.Expression,
): { name: string; isLet: boolean; owned: boolean } | undefined {
  const bare = unwrapped(node);
  if (!ts.isIdentifier(bare)) return undefined;
  const found = declaredAs(types, bare);
  if (found.kind !== "own" || !ts.isVariableDeclaration(found.node)) return undefined;
  const list = found.node.parent;
  if (!ts.isVariableDeclarationList(list) || !ts.isVariableStatement(list.parent)) return undefined;
  if (!ts.isSourceFile(list.parent.parent)) return undefined;
  return {
    name: bare.text,
    isLet: (list.flags & ts.NodeFlags.Const) === 0,
    owned: statesOwned(types, found.node.type ?? found.node.name),
  };
}

const ASSIGNMENTS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.EqualsToken,
  ts.SyntaxKind.PlusEqualsToken,
  ts.SyntaxKind.MinusEqualsToken,
  ts.SyntaxKind.AsteriskEqualsToken,
  ts.SyntaxKind.SlashEqualsToken,
  ts.SyntaxKind.PercentEqualsToken,
  ts.SyntaxKind.AsteriskAsteriskEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.AmpersandAmpersandEqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
  ts.SyntaxKind.BarEqualsToken,
  ts.SyntaxKind.AmpersandEqualsToken,
  ts.SyntaxKind.CaretEqualsToken,
  ts.SyntaxKind.LessThanLessThanEqualsToken,
  ts.SyntaxKind.GreaterThanGreaterThanEqualsToken,
  ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken,
]);

/** The target an assignment, `++`, `--` or `delete` writes, when one is written to. */
function writtenTarget(node: ts.Node): ts.Expression | undefined {
  if (ts.isBinaryExpression(node) && ASSIGNMENTS.has(node.operatorToken.kind)) return node.left;
  if (
    (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
    (node.operator === ts.SyntaxKind.PlusPlusToken ||
      node.operator === ts.SyntaxKind.MinusMinusToken)
  ) {
    return node.operand;
  }
  if (ts.isDeleteExpression(node)) return node.expression;
  return undefined;
}

/** The object a member access is on, through every level: `this` in `this.a.b[k]`. */
function rootOf(node: ts.Expression): ts.Expression {
  const bare = unwrapped(node);
  return ts.isPropertyAccessExpression(bare) || ts.isElementAccessExpression(bare)
    ? rootOf(bare.expression)
    : bare;
}

/** The first level under `this` of a member access: `stats` in `this.stats.last`. */
function fieldUnderThis(node: ts.Expression): string | undefined {
  const bare = unwrapped(node);
  if (!ts.isPropertyAccessExpression(bare) && !ts.isElementAccessExpression(bare)) return undefined;
  return thisField(bare) ?? fieldUnderThis(bare.expression);
}

/** The methods a request can run: neither the constructor, nor a setup hook, nor static. */
function requestMethods(node: ts.ClassDeclaration): { name: string; body: ts.Node }[] {
  return node.members.flatMap((member): { name: string; body: ts.Node }[] => {
    if (isStatic(member)) return [];
    const name = member.name === undefined ? undefined : nameOf(member.name);
    if (name === undefined || SETUP_HOOKS.has(name)) return [];
    if (
      (ts.isMethodDeclaration(member) || ts.isSetAccessorDeclaration(member)) &&
      member.body !== undefined
    ) {
      return [{ name, body: member.body }];
    }
    if (
      ts.isPropertyDeclaration(member) &&
      member.initializer !== undefined &&
      ts.isArrowFunction(unwrapped(member.initializer))
    ) {
      return [{ name, body: member.initializer }];
    }
    return [];
  });
}

/** `!this.x`, `this.x === undefined`, `this.x == null`, …: a test that the field is not set yet. */
function testsUnset(test: ts.Expression, field: string): boolean {
  const bare = unwrapped(test);
  if (ts.isPrefixUnaryExpression(bare) && bare.operator === ts.SyntaxKind.ExclamationToken) {
    return thisField(bare.operand) === field;
  }
  if (!ts.isBinaryExpression(bare)) return false;
  const kind = bare.operatorToken.kind;
  if (kind !== ts.SyntaxKind.EqualsEqualsEqualsToken && kind !== ts.SyntaxKind.EqualsEqualsToken) {
    return false;
  }
  const nothing = (node: ts.Expression): boolean => {
    const value = unwrapped(node);
    return (
      value.kind === ts.SyntaxKind.NullKeyword ||
      (ts.isIdentifier(value) && value.text === "undefined")
    );
  };
  return (
    (thisField(bare.left) === field && nothing(bare.right)) ||
    (thisField(bare.right) === field && nothing(bare.left))
  );
}

/** Whether a value reads a parameter of the method (request data comes in through them). */
function readsParameters(types: TypeQueries, value: ts.Node, method: ts.Node): boolean {
  const parameters = new Set<ts.Node>(
    ts.isFunctionLike(method)
      ? method.parameters
      : ts.isFunctionLike(method.parent)
        ? method.parent.parameters
        : [],
  );
  let found = false;
  const visit = (at: ts.Node): void => {
    if (found) return;
    if (ts.isIdentifier(at)) {
      const declared = declaredAs(types, at);
      if (declared.kind === "own" && parameters.has(declared.node)) {
        found = true;
        return;
      }
    }
    ts.forEachChild(at, visit);
  };
  visit(value);
  return found;
}

/**
 * The lazy initialisation `at` makes of field `field`: `this.x ??= value`, or `this.x = value`
 * under `if (!this.x)`; null when it is another write, or when the value reads the method's
 * parameters.
 */
function lazyWrite(
  types: TypeQueries,
  at: ts.Node,
  field: string,
  method: ts.Node,
): { promise: boolean } | null {
  if (!ts.isBinaryExpression(at)) return null;
  const kind = at.operatorToken.kind;
  let lazy = kind === ts.SyntaxKind.QuestionQuestionEqualsToken;
  if (!lazy && kind === ts.SyntaxKind.EqualsToken) {
    for (let node: ts.Node = at; node !== method && !ts.isSourceFile(node); node = node.parent) {
      const parent = node.parent;
      if (ts.isIfStatement(parent) && parent.thenStatement === node) {
        lazy = testsUnset(parent.expression, field);
        break;
      }
      if (ts.isFunctionLike(parent)) break;
    }
  }
  if (!lazy || readsParameters(types, at.right, method)) return null;
  return { promise: types.isPromiseLike(at.right) };
}

/** What the methods of a provider class write that outlives a call, in source order. */
export function stateWritesOf(types: TypeQueries, node: ts.ClassDeclaration): StateWrite[] {
  const fields = fieldsOf(types, node);
  const writes: StateWrite[] = [];
  for (const method of requestMethods(node)) {
    const add = (
      target: StateWrite["target"],
      written: ts.Node,
      how: StateWrite["how"],
      at: ts.Node,
    ): void => {
      writes.push({
        target,
        written: oneLine(written),
        how,
        method: method.name,
        lazy:
          target.kind === "field" && how.kind === "assign"
            ? lazyWrite(types, at, target.name, method.body)
            : null,
        location: locationOf(at),
      });
    };
    const visit = (at: ts.Node): void => {
      const target = writtenTarget(at);
      if (target !== undefined) {
        const direct = thisField(target);
        const under = direct === undefined ? fieldUnderThis(target) : undefined;
        const variable = moduleVariable(types, rootOf(target));
        if (direct !== undefined && fields.get(direct)?.owned !== true) {
          add({ kind: "field", name: direct }, target, { kind: "assign" }, at);
        } else if (under !== undefined && fields.get(under)?.created === true) {
          if (fields.get(under)?.owned !== true) {
            add({ kind: "field", name: under }, target, { kind: "assign" }, at);
          }
        } else if (
          variable !== undefined &&
          !variable.owned &&
          (variable.isLet || unwrapped(target) !== rootOf(target))
        ) {
          add({ kind: "module", name: variable.name }, target, { kind: "assign" }, at);
        }
      }
      if (ts.isCallExpression(at) && ts.isPropertyAccessExpression(at.expression)) {
        const method = at.expression.name.text;
        const receiver = at.expression.expression;
        const collection = COLLECTIONS.has(types.platformTypeOf(receiver) ?? "");
        if (MUTATING.has(method) && collection) {
          const field = thisField(receiver);
          const variable = moduleVariable(types, receiver);
          const how = { kind: "call", method } as const;
          if (field !== undefined) {
            const known = fields.get(field);
            if (known?.created === true && !known.owned) {
              add({ kind: "field", name: field }, receiver, how, at);
            }
          } else if (variable !== undefined && !variable.owned) {
            add({ kind: "module", name: variable.name }, receiver, how, at);
          }
        }
      }
      ts.forEachChild(at, visit);
    };
    visit(method.body);
  }
  return writes;
}
