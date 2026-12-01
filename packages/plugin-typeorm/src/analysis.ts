// `typeorm/queries`, the analysis the TypeORM pack publishes for other packs:
// for each TypeORM query call of the project, what the facts table says it does, and the columns
// a load selects. The NestJS pack asks it whether a query selects a column, instead of matching
// `select` and `addSelect` as text.
import ts from "@stateward/core/typescript";
import type { AnalysisContext, PluginAnalysis } from "@stateward/core";
import { flowsOf } from "./builders.js";
import type { Flow } from "./builders.js";
import type { Effect, Returns } from "./facts.js";
import { literalText, objectLiteralOf, propertyOf, typeormCall, unwrapped } from "./typeorm.js";
import type { TypeormCall } from "./typeorm.js";

/**
 * The columns a load names in its selection, by property: `select: { password: true }` in its
 * find options, `select("user.password")` or `addSelect("user.password")` on its query builder.
 * `unread` when a selection is not written as literals.
 */
export type Selected = { kind: "read"; columns: string[] } | { kind: "unread"; reason: string };

/** One TypeORM query call: where it is, what the facts table says it does, and its selection. */
export type QueryCallFact = {
  /** The call's offsets in its file. */
  start: number;
  end: number;
  method: string;
  /** The class the method is declared in: `Repository`, `SelectQueryBuilder`. */
  owner: string | null;
  /** From the facts table; null when the table does not hold the method (not checked). */
  effect: Effect | null;
  returns: Returns | null;
  /** For a load: the columns it selects; null for any other call. */
  selected: Selected | null;
};

/** `typeorm/queries`: the TypeORM query calls of each file, by file, in source order. */
export type TypeormQueries = { files: Record<string, QueryCallFact[]> };

/** The column a selection string names: `password` of `user.password`. */
function columnOf(text: string): string {
  return text.slice(text.lastIndexOf(".") + 1);
}

/** The selection of find options: `select: { password: true }` or `select: ["password"]`. */
function optionsSelection(ctx: AnalysisContext, options: ts.Expression | undefined): Selected {
  if (options === undefined) return { kind: "read", columns: [] };
  const object = objectLiteralOf(ctx.types, options);
  if (object === undefined)
    return { kind: "unread", reason: "its options are built outside the call" };
  const select = propertyOf(object, "select");
  if (select === undefined) {
    return object.properties.every((one) => ts.isPropertyAssignment(one))
      ? { kind: "read", columns: [] }
      : { kind: "unread", reason: "its options are spread" };
  }
  const value = unwrapped(select.initializer);
  const columns: string[] = [];
  if (ts.isArrayLiteralExpression(value)) {
    for (const element of value.elements) {
      const text = literalText(unwrapped(element));
      if (text === undefined)
        return { kind: "unread", reason: "a selected column is not a literal" };
      columns.push(text);
    }
    return { kind: "read", columns };
  }
  const listed = objectLiteralOf(ctx.types, value);
  if (listed === undefined)
    return { kind: "unread", reason: "its `select` is built outside the call" };
  for (const property of listed.properties) {
    if (!ts.isPropertyAssignment(property)) {
      return { kind: "unread", reason: "its `select` is spread" };
    }
    if (unwrapped(property.initializer).kind === ts.SyntaxKind.FalseKeyword) continue;
    columns.push(property.name.getText());
  }
  return { kind: "read", columns };
}

/**
 * The selection of a query builder load, over every statement of its flow (`const qb = …;
 * qb.addSelect(…); qb.getOne()`). Unread when the builder is created in another function, passed
 * to one, or a selection is not a string literal: never an empty selection by default.
 */
function builderSelection(flows: readonly Flow[], call: ts.CallExpression): Selected {
  const flow = flows.find((one) =>
    one.segments.some((segment) => segment.steps.some((step) => step.call === call)),
  );
  if (flow === undefined || flow.segments[0]?.fresh !== true) {
    return { kind: "unread", reason: "the query builder is created in another function" };
  }
  const escape = flow.escapes[0];
  if (escape !== undefined) {
    return { kind: "unread", reason: `the query builder is passed to \`${escape.callee}\`` };
  }
  const columns: string[] = [];
  for (const step of flow.segments.flatMap((segment) => segment.steps)) {
    if (step.fact?.step?.kind !== "select") continue;
    // The first argument is the selection; a second one is its alias.
    const [first] = step.call.arguments;
    if (first === undefined) continue;
    const bare = unwrapped(first);
    const values = ts.isArrayLiteralExpression(bare) ? [...bare.elements] : [bare];
    for (const value of values) {
      const text = literalText(unwrapped(value));
      if (text === undefined)
        return { kind: "unread", reason: "a selection is not a string literal" };
      columns.push(columnOf(text));
    }
  }
  return { kind: "read", columns };
}

function selectionOf(
  ctx: AnalysisContext,
  flows: () => readonly Flow[],
  found: TypeormCall,
): Selected | null {
  if (found.fact?.effect !== "load") return null;
  if (found.kind === "builder") return builderSelection(flows(), found.call);
  const argument = found.fact.argument;
  if (argument?.holds !== "options") return { kind: "read", columns: [] };
  const index = argument.index + (found.kind === "manager" ? 1 : 0);
  return optionsSelection(ctx, found.call.arguments[index]);
}

function summarize(ctx: AnalysisContext): QueryCallFact[] | undefined {
  const calls: QueryCallFact[] = [];
  let read: Flow[] | undefined;
  const flows = (): readonly Flow[] => (read ??= flowsOf(ctx));
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const found = typeormCall(ctx, node);
      if (found?.kind !== undefined && found.fact?.effect !== "builder") {
        calls.push({
          start: node.getStart(),
          end: node.getEnd(),
          method: found.method,
          owner: found.owner ?? null,
          effect: found.fact?.effect ?? null,
          returns: found.fact?.returns ?? null,
          selected: selectionOf(ctx, flows, found),
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ctx.sourceFile);
  return calls.length === 0 ? undefined : calls;
}

function solve(summaries: ReadonlyMap<string, QueryCallFact[]>): TypeormQueries {
  return { files: Object.fromEntries(summaries) };
}

/** `Plugin.analyses.queries` of the TypeORM pack: `typeorm/queries`. */
export const queries: PluginAnalysis<QueryCallFact[], TypeormQueries> = { summarize, solve };
