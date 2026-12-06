/*
 * The paths through one synchronous run of a function: which writes each path leaves at its end.
 * React applies the writes of one run together (`REACT_RUNS` in state-model.ts), so a path's end
 * state is the last write of each state on it.
 */
import ts from "@stateward/core/typescript";
import type { MomentEnd, StateWrite, TypeQueries } from "@stateward/core";
import { isSafePlatformCall } from "@stateward/core";
import { isFunctionNode } from "./effects.js";
import { calleeName, reactName } from "./react.js";

/** The most paths one run is followed on before its writes are taken one by one instead. */
const MAX_PATHS = 64;
/** The most rounds a loop body is followed before the rule stops and says so. */
export const MAX_ROUNDS = 8;

/** The writes of one path through a run so far, by state; a later write replaces an earlier one. */
export type Path = ReadonlyMap<string, StateWrite>;
/** A `break` or `continue`, with its label when it has one. */
type Jump = { label: string | undefined; path: Path };
type Flow = { normal: Path[]; returned: Path[]; thrown: Path[]; broke: Jump[]; continued: Jump[] };

export const EMPTY_PATH: Path = new Map();

/** Too many paths in one run: its writes are then taken one by one, which only adds tuples. */
export class TooManyPaths extends Error {
  constructor() {
    super("too many paths");
    this.name = "TooManyPaths";
  }
}

/** A loop whose paths do not settle within the rounds allowed: the component is not checked. */
export class LoopDoesNotSettle extends Error {
  constructor(readonly loop: ts.Node) {
    super("a loop does not settle");
    this.name = "LoopDoesNotSettle";
  }
}

export type RunContext = {
  types: TypeQueries;
  /** The most rounds a loop body is followed (`MAX_ROUNDS`). */
  maxRounds: number;
  /** The state a setter call writes, by the call; undefined for any other call. */
  writeOf: (call: ts.CallExpression) => StateWrite | undefined;
  /** Ends the current run on every path: records each path's writes as a moment. */
  commit: (paths: readonly Path[], endsBy: MomentEnd) => void;
  /** A write that a later write of the same state replaces on some path, and that later write. */
  overridden: (write: StateWrite, by: StateWrite) => void;
  /** Statements no path reaches (after a `return`, a `throw`, a `break`). */
  unreachable: (nodes: readonly ts.Node[]) => void;
};

function pathKey(path: Path): string {
  return JSON.stringify(
    [...path.values()]
      .sort((left, right) => left.variable.localeCompare(right.variable))
      .map((write) => [write.variable, write.value, write.at.start]),
  );
}

function distinct(paths: readonly Path[]): Path[] {
  return [...new Map(paths.map((path) => [pathKey(path), path])).values()];
}

function distinctJumps(jumps: readonly Jump[]): Jump[] {
  return [
    ...new Map(jumps.map((jump) => [`${jump.label ?? ""}:${pathKey(jump.path)}`, jump])).values(),
  ];
}

const nothing = (normal: Path[]): Flow => ({
  normal,
  returned: [],
  thrown: [],
  broke: [],
  continued: [],
});

function joined(...flows: Flow[]): Flow {
  return {
    normal: distinct(flows.flatMap((flow) => flow.normal)),
    returned: distinct(flows.flatMap((flow) => flow.returned)),
    thrown: distinct(flows.flatMap((flow) => flow.thrown)),
    broke: distinctJumps(flows.flatMap((flow) => flow.broke)),
    continued: distinctJumps(flows.flatMap((flow) => flow.continued)),
  };
}

/** `next` run after `flow`: the ways out of both, and the paths that go on from `next`. */
function then(flow: Flow, next: Flow): Flow {
  return { ...joined({ ...flow, normal: [] }, next), normal: next.normal };
}

const paths = (jumps: readonly Jump[]): Path[] => jumps.map((jump) => jump.path);

type Loop =
  ts.ForStatement | ts.ForOfStatement | ts.ForInStatement | ts.WhileStatement | ts.DoStatement;

function isLoop(node: ts.Node): node is Loop {
  return (
    ts.isForStatement(node) ||
    ts.isForOfStatement(node) ||
    ts.isForInStatement(node) ||
    ts.isWhileStatement(node) ||
    ts.isDoStatement(node)
  );
}

/** Follows one function's own code (not the functions declared in it) on every path. */
export class RunWalker {
  /** Where each path that ends by a throw throws, by its writes: the first such place. */
  private readonly throws = new Map<string, ts.Node>();

  constructor(private readonly context: RunContext) {}

  /** The place a path that ends by a throw throws: a `throw` statement or the step that can. */
  throwSiteOf(path: Path): ts.Node | undefined {
    return this.throws.get(pathKey(path));
  }

  /** Paths that throw at `node`, recorded so a note can say where. */
  private throwing(node: ts.Node, thrown: readonly Path[]): Path[] {
    for (const path of thrown) {
      const key = pathKey(path);
      if (path.size > 0 && !this.throws.has(key)) this.throws.set(key, node);
    }
    return [...thrown];
  }

  statements(statements: readonly ts.Node[], entry: Path[]): Flow {
    let flow = nothing(entry);
    for (const [index, statement] of statements.entries()) {
      if (flow.normal.length === 0) {
        // Only what follows a `return`, a `throw`, a `break` or a `continue` here is unreachable.
        if (entry.length > 0) this.context.unreachable(statements.slice(index));
        break;
      }
      flow = then(flow, this.statement(statement, flow.normal));
    }
    return flow;
  }

  private statement(node: ts.Node, entry: Path[], label?: string): Flow {
    if (entry.length > MAX_PATHS) throw new TooManyPaths();
    if (ts.isBlock(node)) return this.statements(node.statements, entry);
    if (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) return nothing(entry);
    if (ts.isIfStatement(node)) return this.ifStatement(node, entry);
    if (ts.isReturnStatement(node)) return this.leave(node.expression, entry, "returned");
    if (ts.isThrowStatement(node)) {
      const flow = this.leave(node.expression, entry, "thrown");
      return { ...flow, thrown: this.throwing(node, flow.thrown) };
    }
    if (ts.isBreakStatement(node)) {
      return { ...nothing([]), broke: entry.map((path) => ({ label: node.label?.text, path })) };
    }
    if (ts.isContinueStatement(node)) {
      return {
        ...nothing([]),
        continued: entry.map((path) => ({ label: node.label?.text, path })),
      };
    }
    if (ts.isTryStatement(node)) return this.tryStatement(node, entry);
    if (ts.isSwitchStatement(node)) return this.switchStatement(node, entry);
    if (ts.isLabeledStatement(node)) return this.labeled(node, entry);
    if (isLoop(node)) return this.loop(node, entry, label);
    return this.children(node, entry);
  }

  private ifStatement(node: ts.IfStatement, entry: Path[]): Flow {
    const condition = this.expression(node.expression, entry);
    const whenTrue = this.statement(node.thenStatement, condition.normal);
    const whenFalse =
      node.elseStatement === undefined
        ? nothing(condition.normal)
        : this.statement(node.elseStatement, condition.normal);
    return joined({ ...condition, normal: [] }, whenTrue, whenFalse);
  }

  /** A `return` or a `throw`: its value, then the way out. */
  private leave(
    expression: ts.Expression | undefined,
    entry: Path[],
    way: "returned" | "thrown",
  ): Flow {
    const value = expression === undefined ? nothing(entry) : this.expression(expression, entry);
    return { ...value, normal: [], [way]: distinct([...value[way], ...value.normal]) };
  }

  /** `label: statement`: a `break label` inside goes on after it. */
  private labeled(node: ts.LabeledStatement, entry: Path[]): Flow {
    const label = node.label.text;
    const inner = this.statement(node.statement, entry, label);
    const out = inner.broke.filter((jump) => jump.label === label);
    return {
      ...inner,
      normal: distinct([...inner.normal, ...paths(out)]),
      broke: inner.broke.filter((jump) => jump.label !== label),
    };
  }

  private tryStatement(node: ts.TryStatement, entry: Path[]): Flow {
    const followed = this.statements(node.tryBlock.statements, entry);
    // The `catch` starts where the `try` can throw (`throwsAt`); when the types say nowhere, it
    // still starts from the try's start, so its writes stay in the model.
    const tried = followed.thrown.length > 0 ? followed : { ...followed, thrown: distinct(entry) };
    // A caught path no longer ends where it threw.
    if (node.catchClause !== undefined) {
      for (const path of tried.thrown) this.throws.delete(pathKey(path));
    }
    const caught =
      node.catchClause === undefined
        ? tried
        : joined(
            { ...tried, thrown: [] },
            this.statements(node.catchClause.block.statements, tried.thrown),
          );
    const block = node.finallyBlock;
    if (block === undefined) return caught;
    // The finally block runs on every way out, and the way out stays what it was.
    const after = (from: Path[]): Flow => this.statements(block.statements, from);
    const exits = (from: Path[], way: "returned" | "thrown"): Flow => {
      const flow = after(from);
      return { ...flow, normal: [], [way]: [...flow[way], ...flow.normal] };
    };
    const jumps = (from: readonly Jump[], way: "broke" | "continued"): Flow[] =>
      [...new Set(from.map((jump) => jump.label))].map((label) => {
        const flow = after(paths(from.filter((jump) => jump.label === label)));
        const again = flow.normal.map((path) => ({ label, path }));
        return { ...flow, normal: [], [way]: [...flow[way], ...again] };
      });
    return joined(
      after(caught.normal),
      exits(caught.returned, "returned"),
      exits(caught.thrown, "thrown"),
      ...jumps(caught.broke, "broke"),
      ...jumps(caught.continued, "continued"),
    );
  }

  private switchStatement(node: ts.SwitchStatement, entry: Path[]): Flow {
    const head = this.expression(node.expression, entry);
    const clauses = node.caseBlock.clauses;
    const flows: Flow[] = [{ ...head, normal: [] }];
    if (!clauses.some((clause) => ts.isDefaultClause(clause))) flows.push(nothing(head.normal));
    // Entered at each clause, falling through the ones after it until a `break`.
    clauses.forEach((entered, start) => {
      const test = ts.isCaseClause(entered)
        ? this.expression(entered.expression, head.normal)
        : nothing(head.normal);
      flows.push({ ...test, normal: [] });
      let current = test.normal;
      for (const clause of clauses.slice(start)) {
        const flow = this.statements(clause.statements, current);
        const own = flow.broke.filter((jump) => jump.label === undefined);
        flows.push(
          { ...flow, normal: [], broke: flow.broke.filter((jump) => jump.label !== undefined) },
          nothing(paths(own)),
        );
        current = flow.normal;
        if (current.length === 0) break;
      }
      flows.push(nothing(current));
    });
    return joined(...flows);
  }

  private loop(node: Loop, entry: Path[], label: string | undefined): Flow {
    const start = ts.isForStatement(node)
      ? node.initializer === undefined
        ? nothing(entry)
        : this.children(node.initializer, entry)
      : ts.isForOfStatement(node) || ts.isForInStatement(node)
        ? this.expression(node.expression, entry)
        : nothing(entry);
    const awaits = ts.isForOfStatement(node) && node.awaitModifier !== undefined;
    const own = (jump: Jump): boolean => jump.label === undefined || jump.label === label;
    const flows: Flow[] = [{ ...start, normal: [] }];
    const seen = new Set<string>();
    let current = start.normal;
    // The body runs zero or more times: follow it until no new path appears.
    for (let round = 0; ; round++) {
      const fresh = current.filter((path) => !seen.has(pathKey(path)));
      if (fresh.length === 0) break;
      if (round === this.context.maxRounds) throw new LoopDoesNotSettle(node);
      fresh.forEach((path) => seen.add(pathKey(path)));
      // `for await` waits for each value, and once more for the end: a new run each time.
      // Each step of a `for…of` over anything but an array runs code that can throw.
      const stepped =
        ts.isForOfStatement(node) && !awaits && !isArrayLike(this.context.types, node.expression)
          ? node.expression
          : undefined;
      const head = awaits
        ? this.awaited(fresh, "await")
        : {
            ...nothing(fresh),
            thrown: stepped === undefined ? [] : this.throwing(stepped, fresh),
          };
      const test =
        ts.isForStatement(node) && node.condition !== undefined
          ? this.expression(node.condition, head.normal)
          : ts.isWhileStatement(node) || ts.isDoStatement(node)
            ? this.expression(node.expression, head.normal)
            : head;
      if (!ts.isDoStatement(node) || round > 0) flows.push(nothing(test.normal));
      const body = this.statement(node.statement, test.normal);
      const next = [...body.normal, ...paths(body.continued.filter(own))];
      const step =
        ts.isForStatement(node) && node.incrementor !== undefined
          ? this.expression(node.incrementor, next)
          : nothing(next);
      flows.push(
        { ...test, normal: [] },
        {
          ...body,
          normal: [],
          broke: body.broke.filter((jump) => jump.label !== undefined),
          continued: body.continued.filter((jump) => !own(jump)),
        },
        nothing(paths(body.broke.filter((jump) => jump.label === undefined))),
        { ...step, normal: [] },
      );
      current = distinct(step.normal);
    }
    return joined(...flows);
  }

  /** Any other node: its expressions and statements in source order. */
  private children(node: ts.Node, entry: Path[]): Flow {
    let flow = nothing(entry);
    const children: ts.Node[] = [];
    ts.forEachChild(node, (child) => {
      children.push(child);
    });
    for (const [index, child] of children.entries()) {
      if (flow.normal.length === 0) {
        if (entry.length > 0) this.context.unreachable(children.slice(index));
        break;
      }
      const next = ts.isExpression(child)
        ? this.expression(child, flow.normal)
        : this.statement(child, flow.normal);
      flow = then(flow, next);
    }
    // Destructuring a value the types do not vouch for can throw once it is read.
    if (
      ts.isVariableDeclaration(node) &&
      !ts.isIdentifier(node.name) &&
      node.initializer !== undefined &&
      readsUnvouched(this.context.types, node.initializer)
    ) {
      const thrown = this.throwing(node.initializer, flow.normal);
      return { ...flow, thrown: distinct([...flow.thrown, ...thrown]) };
    }
    return flow;
  }

  /** Ends the run on `entry` at an `await` or a `yield`: a new run starts with nothing written. */
  private awaited(entry: Path[], endsBy: "await" | "yield"): Flow {
    this.context.commit(entry, endsBy);
    // A rejected promise throws here, with nothing written yet in the new run.
    return { ...nothing([EMPTY_PATH]), thrown: [EMPTY_PATH] };
  }

  expression(node: ts.Expression, entry: Path[]): Flow {
    const flow = this.evaluate(node, entry);
    // A way out of the run, with the writes made so far, where the code can throw.
    if (!this.throwsAt(node)) return flow;
    return { ...flow, thrown: distinct([...flow.thrown, ...this.throwing(node, flow.normal)]) };
  }

  /**
   * Whether the code can throw at this node, after its operands. The types are trusted, as
   * everywhere in the rule: a property read of a typed value that is not nullable does not throw
   * (a getter that throws is not followed). It can throw at a call (not a setter call, React's
   * own functions or the platform's safe calls), at `new`, at a tagged template, at a read through a value the types
   * do not vouch for (`readsUnvouched`), and at a spread of a value that is not an array.
   */
  private throwsAt(node: ts.Expression): boolean {
    const types = this.context.types;
    if (ts.isNewExpression(node)) return !isSafePlatformCall(node, types);
    // A tagged template calls its tag.
    if (ts.isTaggedTemplateExpression(node)) return true;
    if (ts.isCallExpression(node)) {
      if (this.context.writeOf(node) !== undefined) return false;
      const callee = calleeName(node.expression);
      if (reactDomName(types, callee) !== undefined || reactName(types, callee) !== undefined) {
        return false;
      }
      return !isSafePlatformCall(node, types);
    }
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      return readsUnvouched(types, node.expression);
    }
    if (ts.isSpreadElement(node)) return !isArrayLike(types, node.expression);
    return false;
  }

  private evaluate(node: ts.Expression, entry: Path[]): Flow {
    if (entry.length > MAX_PATHS) throw new TooManyPaths();
    if (isFunctionNode(node) || ts.isClassExpression(node)) return nothing(entry);
    if (ts.isAwaitExpression(node) || ts.isYieldExpression(node)) {
      const operand =
        node.expression === undefined ? nothing(entry) : this.expression(node.expression, entry);
      const endsBy = ts.isAwaitExpression(node) ? "await" : "yield";
      return then(operand, this.awaited(operand.normal, endsBy));
    }
    if (ts.isConditionalExpression(node)) {
      const condition = this.expression(node.condition, entry);
      return joined(
        { ...condition, normal: [] },
        this.expression(node.whenTrue, condition.normal),
        this.expression(node.whenFalse, condition.normal),
      );
    }
    if (
      ts.isBinaryExpression(node) &&
      [
        ts.SyntaxKind.AmpersandAmpersandToken,
        ts.SyntaxKind.BarBarToken,
        ts.SyntaxKind.QuestionQuestionToken,
      ].includes(node.operatorToken.kind)
    ) {
      const left = this.expression(node.left, entry);
      return joined(left, this.expression(node.right, left.normal));
    }
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) return this.call(node, entry);
    return this.children(node, entry);
  }

  private call(node: ts.CallExpression | ts.NewExpression, entry: Path[]): Flow {
    let flow = this.expression(node.expression, entry);
    for (const argument of node.arguments ?? []) {
      flow = then(flow, this.expression(argument, flow.normal));
    }
    if (ts.isNewExpression(node)) return flow;
    const write = this.context.writeOf(node);
    if (write !== undefined) {
      const written = flow.normal.map((path) => {
        const earlier = path.get(write.variable);
        if (earlier !== undefined) this.context.overridden(earlier, write);
        return new Map(path).set(write.variable, write);
      });
      return { ...flow, normal: distinct(written) };
    }
    const types = this.context.types;
    const domName = reactDomName(types, calleeName(node.expression));
    if (domName !== undefined && REACT_RUNS.endsRun.has(domName)) {
      this.context.commit(flow.normal, "run-end");
      return { ...flow, normal: [EMPTY_PATH] };
    }
    return flow;
  }
}

/**
 * Whether reading through `value` (a property, an index, destructuring) can throw although the
 * types allow it: `value` is, or is read through, an unchecked index, a `!`, a cast that narrows,
 * or a value typed `any`.
 */
export function readsUnvouched(types: TypeQueries, value: ts.Expression): boolean {
  for (let current: ts.Expression = value; ;) {
    if (types.hasNoType(current)) return true;
    if (ts.isParenthesizedExpression(current)) current = current.expression;
    else if (ts.isNonNullExpression(current)) return true;
    else if (ts.isAsExpression(current) || ts.isTypeAssertionExpression(current)) {
      if (!types.isAssignableTo(current.expression, current)) return true;
      current = current.expression;
    } else if (ts.isElementAccessExpression(current)) {
      if (isUncheckedIndex(types, current)) return true;
      current = current.expression;
    } else if (ts.isPropertyAccessExpression(current)) current = current.expression;
    else return false;
  }
}

/**
 * An index into a record or an array that `noUncheckedIndexedAccess` would check: its type
 * leaves out `undefined` although the key may be missing (`messages[error.message]`).
 */
export function isUncheckedIndex(types: TypeQueries, access: ts.ElementAccessExpression): boolean {
  const index = types.indexSignatureOf(access.expression);
  if (index === undefined || index.valueCanBeUndefined || types.canBeUndefined(access)) {
    return false;
  }
  // A key the type declares (`pair[0]` of a tuple, `table["a"]`) is checked.
  const key = access.argumentExpression;
  const keys = types.propertyKeysOf(access.expression);
  return !(
    (ts.isStringLiteral(key) || ts.isNumericLiteral(key)) &&
    typeof keys === "object" &&
    keys.required.includes(key.text)
  );
}

/** An array, a tuple or a string: iterating or spreading it runs no code of the project. */
function isArrayLike(types: TypeQueries, node: ts.Expression): boolean {
  if (types.arrayCanBeEmpty(node) !== undefined) return true;
  const kinds = types.valueKindsOf(node);
  return kinds !== "unknown" && kinds.length > 0 && kinds.every((kind) => kind.kind === "string");
}

/**
 * How React applies state updates, as this model reads them. Stated here as data with its source,
 * since core knows no library (SW2).
 *
 * - React 18 and later batch every update made in one synchronous run, in event handlers, effects,
 *   promise callbacks and timers alike, when the app renders with `createRoot`
 *   (https://react.dev/blog/2022/03/29/react-v18#new-feature-automatic-batching). A run ends at
 *   an `await`, a `return`, a `throw` and the end of a callback; each callback is a run of its own.
 * - `flushSync` applies the updates made before it at once
 *   (https://react.dev/reference/react-dom/flushSync), so it ends a run.
 * - Updates inside `startTransition` are applied as a transition, apart from the urgent updates
 *   around it (https://react.dev/reference/react/startTransition): its callback is a run of its own.
 */
export const REACT_RUNS: { version: string; endsRun: ReadonlySet<string> } = {
  version: ">=18",
  endsRun: new Set(["flushSync"]),
};

/** The packages `flushSync` is declared in: React DOM, or its types. */
const REACT_DOM_PACKAGES: ReadonlySet<string> = new Set(["react-dom", "@types/react-dom"]);

/** The name a node is declared with in React DOM (`flushSync`), or undefined. */
function reactDomName(types: TypeQueries, node: ts.Node): string | undefined {
  const symbol = types.symbolAt(node);
  const declaration = symbol === undefined ? undefined : types.declarationOf(symbol);
  if (symbol === undefined || declaration === undefined) return undefined;
  const owner = types.packageOf(declaration.file);
  return owner !== undefined && REACT_DOM_PACKAGES.has(owner) ? symbol.name : undefined;
}
