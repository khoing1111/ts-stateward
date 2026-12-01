// Query builder chains as the code writes them: `repo.createQueryBuilder("a").where(…).take(10)`,
// and a builder held in a variable and called again later in the same function. The rules that
// read where conditions and page order walk these flows in source order.
import ts from "@stateward/core/typescript";
import type { FileContext } from "@stateward/core";
import type { MethodFact } from "./facts.js";
import { literalText, oneLine, typeormCall, unwrapped } from "./typeorm.js";

/** What the flows of a file are read with: its types, its source and its path. */
export type BuilderContext = Pick<FileContext, "types" | "sourceFile" | "file">;

/** A method call on a TypeORM query builder, in a chain. */
export type Step = {
  call: ts.CallExpression;
  /** The method's name as written: `where` in `qb.where(…)`. */
  name: ts.MemberName;
  method: string;
  /** The builder class the method is declared in: `SelectQueryBuilder`. */
  builder: string;
  /** What the facts table says of the method. */
  fact: MethodFact | undefined;
};

/** One chain of builder calls: the calls after the builder is created, inner to outer. */
export type Segment = {
  steps: Step[];
  /** The outermost call of the chain: where the segment sits in the code. */
  top: ts.CallExpression;
  /** The chain creates its builder (`createQueryBuilder`, `subQuery`): nothing came before it. */
  fresh: boolean;
  /** The alias `createQueryBuilder` gives the entity, when the chain creates the builder with one. */
  alias: string | undefined;
  /** What the first step is called on, when the chain does not create its builder: `qb`. */
  receiver: ts.Expression | undefined;
};

/** A builder passed to a function the pack does not read: `applyFilters(qb)`. */
export type Escape = { call: ts.CallExpression | ts.NewExpression; callee: string };

/** A builder from where it is created to its last call in the function, in source order. */
export type Flow = {
  segments: Segment[];
  /** The variable holding the builder (`qb`), or undefined for a single chain. */
  variable: string | undefined;
  escapes: Escape[];
};

/** Builder methods that return a new builder, not the one they are called on. */

/** Whether `call` is the receiver of another call: `a()` in `a().b()`. */
function isReceiver(call: ts.CallExpression): boolean {
  const parent = call.parent;
  return (
    ts.isPropertyAccessExpression(parent) &&
    parent.expression === call &&
    ts.isCallExpression(parent.parent) &&
    parent.parent.expression === parent
  );
}

/** The alias a `createQueryBuilder` call gives: its only string argument. */
function aliasOf(call: ts.CallExpression): string | undefined {
  for (const argument of call.arguments) {
    const text = literalText(unwrapped(argument));
    if (text !== undefined) return text;
  }
  return undefined;
}

/** The chain whose outermost call is `top`, from the last builder it creates; undefined when none. */
function segmentOf(ctx: BuilderContext, top: ts.CallExpression): Segment | undefined {
  const calls: ts.CallExpression[] = [];
  let node: ts.Expression = top;
  while (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    calls.push(node);
    node = unwrapped(node.expression.expression);
  }
  calls.reverse();
  let steps: Step[] = [];
  let fresh = false;
  let alias: string | undefined;
  let receiver: ts.Expression | undefined;
  for (const call of calls) {
    const found = typeormCall(ctx, call);
    const callee = call.expression;
    if (!ts.isPropertyAccessExpression(callee)) break;
    if (found?.fact?.step?.kind === "new") {
      steps = [];
      fresh = true;
      alias = found.method === "createQueryBuilder" ? aliasOf(call) : undefined;
      receiver = undefined;
      continue;
    }
    if (found?.kind !== "builder" || found.owner === undefined) {
      // A call that is not a builder method ends the chain: what it returns is something else.
      if (steps.length > 0 || fresh) break;
      continue;
    }
    if (steps.length === 0 && !fresh) receiver = unwrapped(callee.expression);
    steps.push({
      call,
      name: callee.name,
      method: found.method,
      builder: found.owner,
      fact: found.fact,
    });
  }
  if (steps.length === 0 && !fresh) return undefined;
  return { steps, top, fresh, alias, receiver };
}

/** The nearest function or the file: the scope a builder variable is followed in. */
function scopeOf(node: ts.Node): ts.Node {
  return ts.findAncestor(node.parent, ts.isFunctionLike) ?? node.getSourceFile();
}

type Tracked = {
  name: string;
  declaration: ts.VariableDeclaration;
  segments: Segment[];
  escapes: Escape[];
  /** Assigned something other than a chain on itself: followed no further. */
  lost: boolean;
};

function symbolId(ctx: BuilderContext, node: ts.Node): string | undefined {
  return ctx.types.symbolAt(node)?.id;
}

/** The flows of query builders in a file, in source order. */
export function flowsOf(ctx: BuilderContext): Flow[] {
  const segments: Segment[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && !isReceiver(node)) {
      const segment = segmentOf(ctx, node);
      if (segment !== undefined) segments.push(segment);
    }
    ts.forEachChild(node, visit);
  };
  visit(ctx.sourceFile);

  // A variable initialised with a chain that creates a builder is followed through its scope.
  const tracked = new Map<string, Tracked>();
  const initializers = new Set<Segment>();
  for (const segment of segments) {
    if (!segment.fresh) continue;
    // `const qb = await repo.createQueryBuilder("a")…`: awaiting a builder gives the builder (a
    // builder is not a promise), as nestjs-realworld-example-app writes it.
    let declaration: ts.Node = segment.top.parent;
    while (ts.isAwaitExpression(declaration) || ts.isParenthesizedExpression(declaration)) {
      declaration = declaration.parent;
    }
    if (
      !ts.isVariableDeclaration(declaration) ||
      !ts.isIdentifier(declaration.name) ||
      declaration.initializer === undefined ||
      unwrapped(declaration.initializer) !== segment.top
    ) {
      continue;
    }
    const id = symbolId(ctx, declaration.name);
    if (id === undefined) continue;
    initializers.add(segment);
    tracked.set(id, {
      name: declaration.name.text,
      declaration,
      segments: [segment],
      escapes: [],
      lost: false,
    });
  }
  const flows: Flow[] = [];
  for (const segment of segments) {
    if (initializers.has(segment)) continue;
    const receiver = segment.receiver;
    const id =
      receiver !== undefined && ts.isIdentifier(receiver) ? symbolId(ctx, receiver) : undefined;
    const holder = id === undefined ? undefined : tracked.get(id);
    if (holder !== undefined && scopeOf(segment.top) === scopeOf(holder.declaration)) {
      holder.segments.push(segment);
    } else {
      flows.push({ segments: [segment], variable: undefined, escapes: [] });
    }
  }
  for (const [id, holder] of tracked) readUses(ctx, id, holder);
  for (const holder of tracked.values()) {
    if (holder.lost) {
      for (const segment of holder.segments) {
        flows.push({ segments: [segment], variable: undefined, escapes: [] });
      }
      continue;
    }
    flows.push({ segments: holder.segments, variable: holder.name, escapes: holder.escapes });
  }
  for (const flow of flows) flow.segments.sort((a, b) => a.top.getStart() - b.top.getStart());
  return flows.sort(
    (a, b) => (a.segments[0]?.top.getStart() ?? 0) - (b.segments[0]?.top.getStart() ?? 0),
  );
}

/** Reads where a tracked builder variable is assigned again or passed to a function. */
function readUses(ctx: BuilderContext, id: string, holder: Tracked): void {
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node !== holder.declaration.name && node.text === holder.name) {
      if (symbolId(ctx, node) === id) readUse(ctx, node, holder);
    }
    ts.forEachChild(node, visit);
  };
  visit(scopeOf(holder.declaration));
}

function readUse(ctx: BuilderContext, use: ts.Identifier, holder: Tracked): void {
  let outer: ts.Node = use;
  while (ts.isParenthesizedExpression(outer.parent)) outer = outer.parent;
  const parent = outer.parent;
  if (
    ts.isBinaryExpression(parent) &&
    parent.left === outer &&
    parent.operatorToken.kind === ts.SyntaxKind.EqualsToken
  ) {
    // `qb = qb.where(…)` keeps the same builder; anything else replaces it.
    const value = unwrapped(parent.right);
    const onItself =
      ts.isCallExpression(value) &&
      holder.segments.some(
        (segment) =>
          segment.top === value &&
          segment.receiver !== undefined &&
          ts.isIdentifier(segment.receiver) &&
          segment.receiver.text === holder.name,
      );
    if (!onItself) holder.lost = true;
    return;
  }
  if (
    (ts.isCallExpression(parent) || ts.isNewExpression(parent)) &&
    parent.arguments?.some((argument) => argument === outer) === true
  ) {
    if (ts.isCallExpression(parent) && typeormCall(ctx, parent) !== undefined) return;
    holder.escapes.push({ call: parent, callee: oneLine(parent.expression) });
  }
}

/** How a message names the builder of a flow, quoted: its variable, or the chain's receiver. */
export function builderName(flow: Flow, segment: Segment): string {
  if (flow.variable !== undefined) return `\`${flow.variable}\``;
  return segment.receiver === undefined ? "the query builder" : `\`${oneLine(segment.receiver)}\``;
}
