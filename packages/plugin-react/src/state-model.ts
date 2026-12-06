/*
 * The React side of the state model: one function component's `useState` values as a
 * `StateModel` that core's library-free analysis reads (`analyzeStateModel`). This file holds
 * every React fact the model uses; core knows none of them.
 */
import ts from "@stateward/core/typescript";
import type {
  GuardCondition,
  Location,
  Moment,
  MomentEnd,
  MomentLabel,
  OpenReason,
  OpenVariable,
  StateClass,
  StateModel,
  StateRead,
  StateWrite,
  TypeQueries,
  ValueKind,
  WriteTrust,
  WrittenValue,
} from "@stateward/core";
import {
  bindingOf,
  cleanupsOf,
  effectsOf,
  enclosingFunction,
  forEachOwn,
  isFunctionNode,
  isRead,
  setterCall,
  type StateBinding,
} from "./effects.js";
import { calleeName, DEPENDENCY_HOOKS, reactName, unwrapped } from "./react.js";
import {
  EMPTY_PATH,
  LoopDoesNotSettle,
  isUncheckedIndex,
  MAX_ROUNDS,
  RunWalker,
  TooManyPaths,
  type Path,
} from "./runs.js";

/** The array methods that change the array they are called on. */
const MUTATING_METHODS: ReadonlySet<string> = new Set([
  "push",
  "pop",
  "shift",
  "unshift",
  "splice",
  "sort",
  "reverse",
  "fill",
  "copyWithin",
]);

export type ComponentState = {
  id: string;
  binding: StateBinding;
  /** The `[value, setValue]` declaration and the statement that holds it. */
  declaration: ts.VariableDeclaration;
  /** The name `value` as declared. */
  name: ts.Identifier;
  classes: readonly StateClass[];
  /** The classes whose values are all falsy (`false`, `null`, `""`, `0`, an enum member of 0). */
  falsy: ReadonlySet<string>;
  /** The type each class of many values stands for, as TypeScript prints it, by class. */
  typeTexts: ReadonlyMap<string, string>;
};

/**
 * Why a state's type gives no classes: `any` declared or inferred, a type that does not resolve
 * (`typeName` when the code writes it), or a state typed `unknown` with a write that has no type,
 * an updater, a setter passed on (`at` is that write or use), or a number literal written beside
 * other numbers (`at` is the `useState` call). `open` is any other type that
 * states nothing about its values, such as a type parameter.
 */
export type UnknownCause =
  | { kind: "any" }
  | { kind: "unresolved"; typeName: string | undefined }
  | { kind: "untyped-write" | "updater" | "setter-passed-on" | "numbers"; at: ts.Node }
  | { kind: "open" };

/** A variable left out of the model: its type gives no classes (`any`, a missing package). */
export type UnknownState = {
  id: string;
  binding: StateBinding;
  name: ts.Identifier;
  cause: UnknownCause;
};

export type ExtractedComponent = {
  kind: "extracted";
  component: ts.SignatureDeclaration;
  name: string;
  model: StateModel;
  states: readonly ComponentState[];
  /** The states left out of the model that a function sets together with a state in it. */
  unknownSetWithOthers: readonly UnknownState[];
  /** The setter calls, by the offset of each call, for messages and fixes. */
  setterCalls: ReadonlyMap<number, ts.CallExpression>;
  /**
   * Where each moment's note goes, by moment id: the setter call of its last write, or, for a
   * run that ends by a throw, the place it throws (`throws`).
   */
  momentNodes: ReadonlyMap<string, { node: ts.Node; throws: boolean }>;
  /** The node each read's place points at, by its offset. */
  readNodes: ReadonlyMap<number, ts.Node>;
};

/** A component whose model cannot be built: the rule says so instead of guessing (SW4). */
export type NotExtracted = {
  kind: "not-checked";
  states: readonly ComponentState[];
  /** What stopped it, in words: "the loop at line 12 has more paths than the rule follows". */
  reason: string;
};

export function locationOf(node: ts.Node): Location {
  const sourceFile = node.getSourceFile();
  return { file: sourceFile.fileName, start: node.getStart(sourceFile), end: node.end };
}

/** The name a component or function is declared under (`Profile`), or undefined. */
export function declaredName(fn: ts.Node): string | undefined {
  if (ts.isFunctionDeclaration(fn) || ts.isFunctionExpression(fn)) {
    if (fn.name !== undefined) return fn.name.text;
  }
  let current: ts.Node = fn.parent;
  // `memo(function Profile() {…})`, `forwardRef((props, ref) => …)`: the variable names it.
  while (ts.isCallExpression(current) || ts.isParenthesizedExpression(current)) {
    current = current.parent;
  }
  if (ts.isVariableDeclaration(current) && ts.isIdentifier(current.name)) return current.name.text;
  return undefined;
}

/** The statement a component is declared by, where a `stateward-check` comment sits above. */
export function declaringStatement(fn: ts.Node): ts.Node {
  let current: ts.Node = fn;
  while (!ts.isSourceFile(current.parent)) current = current.parent;
  return current;
}

/**
 * The function components of a file: functions declared at module level (or wrapped in a call
 * such as `memo`) under a capitalized name. Custom hooks (`useForm`) are not components.
 */
export function componentsIn(sourceFile: ts.SourceFile): ts.SignatureDeclaration[] {
  const found: ts.SignatureDeclaration[] = [];
  const visit = (node: ts.Node): void => {
    if (
      (ts.isFunctionDeclaration(node) ||
        ts.isArrowFunction(node) ||
        ts.isFunctionExpression(node)) &&
      /^[A-Z]/.test(declaredName(node) ?? "") &&
      ts.isSourceFile(declaringStatement(node).parent) &&
      enclosingFunctionOf(node) === undefined
    ) {
      found.push(node);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

function enclosingFunctionOf(node: ts.Node): ts.SignatureDeclaration | undefined {
  for (let current = node.parent; !ts.isSourceFile(current); current = current.parent) {
    if (isFunctionNode(current)) return current;
  }
  return undefined;
}

// ---- classes ------------------------------------------------------------------------------------

const EMPTY_STRING = '""';
const NON_EMPTY_STRING = "non-empty string";
const EMPTY_ARRAY = "[]";
const NON_EMPTY_ARRAY = "non-empty array";
const VALUE = "value";

type Domain = Pick<ComponentState, "classes" | "falsy" | "typeTexts">;

/** A state's classes from its type's kinds of value; undefined when its type gives none. */
function domainOfKinds(kinds: readonly ValueKind[] | "unknown"): Domain | undefined {
  if (kinds === "unknown") return undefined;
  const classes = new Map<string, StateClass>();
  const falsy = new Set<string>();
  const typeTexts = new Map<string, string>();
  const add = (id: string, holds: StateClass["holds"]) => classes.set(id, { id, holds });
  for (const kind of kinds) {
    switch (kind.kind) {
      case "literal":
        add(kind.literal.label, "one-value");
        // Falsiness is the value's, not the label's: `Mode.Off = 0` is falsy.
        if (!kind.literal.value) falsy.add(kind.literal.label);
        break;
      case "string":
        add(EMPTY_STRING, "one-value");
        add(NON_EMPTY_STRING, "many-values");
        falsy.add(EMPTY_STRING);
        typeTexts.set(EMPTY_STRING, kind.text).set(NON_EMPTY_STRING, kind.text);
        break;
      case "array":
        if (kind.canBeEmpty) add(EMPTY_ARRAY, "one-value");
        add(NON_EMPTY_ARRAY, "many-values");
        typeTexts.set(EMPTY_ARRAY, kind.text).set(NON_EMPTY_ARRAY, kind.text);
        break;
      case "other":
        add(VALUE, "many-values");
        typeTexts.set(VALUE, kind.text);
        break;
    }
  }
  // A falsy literal, `""` and `[]` hold nothing yet.
  const marked = (stateClass: StateClass): StateClass =>
    falsy.has(stateClass.id) || stateClass.id === EMPTY_ARRAY
      ? { ...stateClass, empty: true }
      : stateClass;
  return { classes: [...classes.values()].map(marked), falsy, typeTexts };
}

/** The classes of the state a kind of written value falls in; undefined when none can be said. */
function classesOfKind(kind: ValueKind, domain: ReadonlySet<string>): string[] | undefined {
  const fallback = domain.has(VALUE) ? [VALUE] : undefined;
  switch (kind.kind) {
    case "literal": {
      if (domain.has(kind.literal.label)) return [kind.literal.label];
      if (typeof kind.literal.value === "string") {
        const id = kind.literal.value === "" ? EMPTY_STRING : NON_EMPTY_STRING;
        return domain.has(id) ? [id] : fallback;
      }
      return fallback;
    }
    case "string": {
      const found = [EMPTY_STRING, NON_EMPTY_STRING].filter((id) => domain.has(id));
      return found.length === 2 ? found : fallback;
    }
    case "array": {
      const ids = kind.canBeEmpty ? [EMPTY_ARRAY, NON_EMPTY_ARRAY] : [NON_EMPTY_ARRAY];
      return ids.every((id) => domain.has(id)) ? ids : fallback;
    }
    case "other":
      return fallback;
  }
}

/**
 * Where TypeScript takes the code's word for the value written to `state` (its declared name):
 * a `!` or a cast (`as`, `<T>`) whose operand's own type does not fit the state, and an index
 * into a record or an array that `noUncheckedIndexedAccess` would check (`messages[key]`).
 * `as const` and a cast of a value that already fits change nothing.
 */
function trustOf(types: TypeQueries, expression: ts.Expression, state: ts.Node): WriteTrust {
  let current = expression;
  while (ts.isParenthesizedExpression(current)) current = current.expression;
  const fits = (operand: ts.Expression) => types.isAssignableTo(operand, state);
  if (ts.isNonNullExpression(current)) {
    return fits(current.expression)
      ? { kind: "typed" }
      : { kind: "type-gap", form: "non-null assertion" };
  }
  if (ts.isAsExpression(current) || ts.isTypeAssertionExpression(current)) {
    const isConst =
      ts.isTypeReferenceNode(current.type) &&
      ts.isIdentifier(current.type.typeName) &&
      current.type.typeName.text === "const";
    if (isConst) return trustOf(types, current.expression, state);
    return fits(current.expression)
      ? { kind: "typed" }
      : { kind: "type-gap", form: "type assertion" };
  }
  if (ts.isElementAccessExpression(current) && isUncheckedIndex(types, current)) {
    return { kind: "type-gap", form: "unchecked index" };
  }
  return { kind: "typed" };
}

/** The classes a written expression can store in a state of `classes`. */
export function writtenValue(
  types: TypeQueries,
  expression: ts.Expression | undefined,
  classes: readonly StateClass[],
): WrittenValue {
  const domain = new Set(classes.map((stateClass) => stateClass.id));
  if (expression === undefined) {
    return domain.has("undefined")
      ? { kind: "classes", classes: ["undefined"] }
      : { kind: "unknown" };
  }
  const value = unwrapped(expression);
  if (ts.isArrayLiteralExpression(value)) {
    if (value.elements.length === 0 && domain.has(EMPTY_ARRAY)) {
      return { kind: "classes", classes: [EMPTY_ARRAY] };
    }
    if (
      value.elements.some((element) => !ts.isSpreadElement(element)) &&
      domain.has(NON_EMPTY_ARRAY)
    ) {
      return { kind: "classes", classes: [NON_EMPTY_ARRAY] };
    }
  }
  const kinds = types.valueKindsOf(value);
  if (kinds === "unknown") return { kind: "unknown" };
  const found = new Set<string>();
  for (const kind of kinds) {
    const ids = classesOfKind(kind, domain);
    if (ids === undefined) return { kind: "unknown" };
    ids.forEach((id) => found.add(id));
  }
  if (found.size === 0) return { kind: "unknown" };
  return { kind: "classes", classes: classes.map((c) => c.id).filter((id) => found.has(id)) };
}

// ---- reads --------------------------------------------------------------------------------------

/** Whether every value of a class is falsy; undefined when some are and some are not. */
function isFalsy(state: ComponentState, id: string): boolean | undefined {
  return id === VALUE ? undefined : state.falsy.has(id);
}

type Conditions = GuardCondition[];

/** The literal a class stands for, when it is one: `null`, `false`, `"idle"`, `""`. */
function literalText(expression: ts.Expression): string | undefined {
  const value = unwrapped(expression);
  if (value.kind === ts.SyntaxKind.NullKeyword) return "null";
  if (value.kind === ts.SyntaxKind.TrueKeyword) return "true";
  if (value.kind === ts.SyntaxKind.FalseKeyword) return "false";
  if (ts.isIdentifier(value) && value.text === "undefined") return "undefined";
  if (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) {
    return JSON.stringify(value.text);
  }
  if (ts.isNumericLiteral(value)) return value.text;
  return undefined;
}

const EQUALITY: readonly ts.SyntaxKind[] = [
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
];

/**
 * The conditions under which `expression` is `truth`, as a conjunction over the states; an empty
 * list when the code gives none it can read (the read then counts as shown, which is safe).
 */
function conditionsOf(
  expression: ts.Expression,
  truth: boolean,
  stateOf: (node: ts.Expression) => ComponentState | undefined,
): Conditions {
  const value = unwrapped(expression);
  if (ts.isPrefixUnaryExpression(value) && value.operator === ts.SyntaxKind.ExclamationToken) {
    return conditionsOf(value.operand, !truth, stateOf);
  }
  if (ts.isBinaryExpression(value)) {
    const operator = value.operatorToken.kind;
    if (operator === ts.SyntaxKind.AmpersandAmpersandToken && truth) {
      return [
        ...conditionsOf(value.left, true, stateOf),
        ...conditionsOf(value.right, true, stateOf),
      ];
    }
    if (operator === ts.SyntaxKind.BarBarToken && !truth) {
      return [
        ...conditionsOf(value.left, false, stateOf),
        ...conditionsOf(value.right, false, stateOf),
      ];
    }
    if (EQUALITY.includes(operator)) return equalityConditions(value, truth, stateOf);
  }
  const state = stateOf(value);
  if (state === undefined) return [];
  const classes = state.classes
    .filter((stateClass) => {
      const falsy = isFalsy(state, stateClass.id);
      return falsy === undefined || falsy !== truth;
    })
    .map((stateClass) => stateClass.id);
  return [{ variable: state.id, classes }];
}

/** `state === literal` and its kin. */
function equalityConditions(
  value: ts.BinaryExpression,
  truth: boolean,
  stateOf: (node: ts.Expression) => ComponentState | undefined,
): Conditions {
  const operator = value.operatorToken.kind;
  const negated =
    operator === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
    operator === ts.SyntaxKind.ExclamationEqualsToken;
  const loose =
    operator === ts.SyntaxKind.EqualsEqualsToken ||
    operator === ts.SyntaxKind.ExclamationEqualsToken;
  const leftLiteral = literalText(value.left);
  const [side, text] =
    leftLiteral === undefined ? [value.left, literalText(value.right)] : [value.right, leftLiteral];
  const state = stateOf(side);
  if (state === undefined || text === undefined) return [];
  const equalTo = new Set(
    loose && (text === "null" || text === "undefined") ? ["null", "undefined"] : [text],
  );
  const wanted = truth !== negated;
  const classes = state.classes
    .filter((stateClass) =>
      stateClass.holds === "many-values"
        ? // A class of many values may or may not equal a literal.
          !wanted || literalMayFall(text, stateClass.id)
        : equalTo.has(stateClass.id) === wanted,
    )
    .map((stateClass) => stateClass.id);
  return [{ variable: state.id, classes }];
}

/** Whether a literal can be a value of a class of many values. */
function literalMayFall(literal: string, id: string): boolean {
  if (id === VALUE) return true;
  if (id === NON_EMPTY_STRING) return literal.startsWith('"') && literal !== EMPTY_STRING;
  return false;
}

/** The guard of a read, from the structure around it inside its own function. */
function guardOf(
  read: ts.Node,
  stateOf: (node: ts.Expression) => ComponentState | undefined,
): Conditions {
  const conditions: Conditions = [];
  let node: ts.Node = read;
  for (let parent = node.parent; !ts.isSourceFile(parent); node = parent, parent = parent.parent) {
    if (ts.isBinaryExpression(parent) && parent.right === node) {
      if (parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
        conditions.push(...conditionsOf(parent.left, true, stateOf));
      } else if (parent.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
        conditions.push(...conditionsOf(parent.left, false, stateOf));
      }
    } else if (ts.isConditionalExpression(parent) && parent.condition !== node) {
      conditions.push(...conditionsOf(parent.condition, parent.whenTrue === node, stateOf));
    } else if (ts.isIfStatement(parent) && parent.expression !== node) {
      conditions.push(...conditionsOf(parent.expression, parent.thenStatement === node, stateOf));
    } else if (ts.isBlock(parent)) {
      // An early return above: `if (!user) return null;` guards what follows.
      for (const statement of parent.statements) {
        if (statement === node) break;
        if (
          ts.isIfStatement(statement) &&
          statement.elseStatement === undefined &&
          endsInReturn(statement.thenStatement)
        ) {
          conditions.push(...conditionsOf(statement.expression, false, stateOf));
        }
      }
    }
    if (isFunctionNode(parent)) break;
  }
  return conditions;
}

function endsInReturn(statement: ts.Statement): boolean {
  if (ts.isReturnStatement(statement) || ts.isThrowStatement(statement)) return true;
  if (!ts.isBlock(statement)) return false;
  const last = statement.statements[statement.statements.length - 1];
  return last !== undefined && endsInReturn(last);
}

// ---- the component ------------------------------------------------------------------------------

/** What the function around a node runs as: the label and the name of its moments. */
function runOf(
  types: TypeQueries,
  fn: ts.SignatureDeclaration,
  component: ts.SignatureDeclaration,
  effectRuns: ReadonlyMap<ts.Node, MomentLabel>,
): { label: MomentLabel; name: string } {
  if (fn === component) return { label: "render", name: "render" };
  const effect = effectRuns.get(fn);
  if (effect !== undefined) return { label: effect, name: effect };
  return { label: "handler", name: handlerName(types, fn) };
}

function handlerName(types: TypeQueries, fn: ts.Node): string {
  const named =
    ts.isFunctionDeclaration(fn) || ts.isFunctionExpression(fn) ? fn.name?.text : undefined;
  if (named !== undefined) return named;
  let current: ts.Node = fn.parent;
  while (ts.isParenthesizedExpression(current)) current = current.parent;
  if (ts.isCallExpression(current)) {
    const callee = calleeName(current.expression);
    const react = reactName(types, callee);
    if (react === "useCallback" || react === "useMemo") return handlerName(types, current);
    // `items.forEach(…)` names it; a function called in place, or a long callee, does not.
    const text = callee.getText();
    if (unwrapped(current.expression) !== fn && /^[\w$.]{1,40}$/.test(text))
      return `${text} callback`;
    return lineName(fn);
  }
  if (ts.isVariableDeclaration(current) && ts.isIdentifier(current.name)) return current.name.text;
  if (ts.isPropertyAssignment(current)) return current.name.getText();
  if (ts.isJsxExpression(current) && ts.isJsxAttribute(current.parent))
    return current.parent.name.getText();
  return lineName(fn);
}

/** "the function at line 12": the name of a function that has none. */
function lineName(fn: ts.Node): string {
  const sourceFile = fn.getSourceFile();
  const line = sourceFile.getLineAndCharacterOfPosition(fn.getStart(sourceFile)).line + 1;
  return `the function at line ${String(line)}`;
}

/** `[count, setCount]` as the dependencies of `useEffect` or `useCallback`. */
function isInDependencyArray(types: TypeQueries, node: ts.Node): boolean {
  const array = node.parent;
  if (!ts.isArrayLiteralExpression(array)) return false;
  const call = array.parent;
  return (
    ts.isCallExpression(call) &&
    call.arguments[1] === array &&
    DEPENDENCY_HOOKS.has(reactName(types, calleeName(call.expression)) ?? "")
  );
}

/** Every function in the component, the component first, in source order. */
function functionsIn(component: ts.SignatureDeclaration): ts.SignatureDeclaration[] {
  const found: ts.SignatureDeclaration[] = [component];
  const visit = (node: ts.Node): void => {
    if (isFunctionNode(node) && node !== component) found.push(node);
    ts.forEachChild(node, visit);
  };
  const body = "body" in component ? component.body : undefined;
  if (body !== undefined) visit(body);
  return found;
}

/** The `useState` values in a component's own body: those with classes, and those without. */
/**
 * How many declarations of the body could be a `useState` (`const [a, …] = f(…)`), read from
 * the syntax alone: at least as many as `statesOf` finds, so a component with fewer than two
 * asks the checker nothing.
 */
function stateShapes(body: ts.Block): number {
  let count = 0;
  for (const statement of body.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      const [first] = ts.isArrayBindingPattern(declaration.name) ? declaration.name.elements : [];
      const init = declaration.initializer;
      if (
        first !== undefined &&
        ts.isBindingElement(first) &&
        ts.isIdentifier(first.name) &&
        init !== undefined &&
        ts.isCallExpression(unwrapped(init))
      ) {
        count++;
      }
    }
  }
  return count;
}

function statesOf(
  types: TypeQueries,
  body: ts.Block,
): { states: ComponentState[]; unknownStates: UnknownState[] } {
  const states: ComponentState[] = [];
  const unknownStates: UnknownState[] = [];
  const ids = new Set<string>();
  for (const statement of body.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isArrayBindingPattern(declaration.name)) continue;
      const [first] = declaration.name.elements;
      if (first === undefined || !ts.isBindingElement(first) || !ts.isIdentifier(first.name))
        continue;
      const bound = bindingOf(types, first.name);
      if (bound?.part !== "state") continue;
      const id = ids.has(bound.binding.state)
        ? `${bound.binding.state}@${String(first.name.getStart())}`
        : bound.binding.state;
      ids.add(id);
      const builtin = types.builtinTypeOf(first.name, "as-is");
      const written =
        builtin === "unknown" ? kindsWrittenTo(types, body, bound.binding) : undefined;
      const domain = domainOfKinds(
        written === undefined
          ? types.valueKindsOf(first.name)
          : written.kind === "kinds"
            ? written.kinds
            : "unknown",
      );
      if (domain !== undefined) {
        const typeTexts = writtenTypeTexts(bound.binding, declaration, domain.typeTexts);
        states.push({
          id,
          binding: bound.binding,
          declaration,
          name: first.name,
          ...domain,
          typeTexts,
        });
        continue;
      }
      const cause: UnknownCause =
        written !== undefined && written.kind !== "kinds"
          ? written
          : builtin === "any"
            ? { kind: "any" }
            : builtin === "unresolved"
              ? { kind: "unresolved", typeName: unresolvedName(types, bound.binding, declaration) }
              : { kind: "open" };
      unknownStates.push({ id, binding: bound.binding, name: first.name, cause });
    }
  }
  return { states, unknownStates };
}

/**
 * The kinds of value a state typed `unknown` holds, read from what is written to it: the initial
 * value and the argument of every setter call in the component. `"unknown"` when a write's type
 * gives no kinds (`any`, `unknown`, an updater, a lazy initializer), or the setter is used other
 * than by a call (passed on, it may write anything). `any` is never read this way: it switches
 * checking off.
 */
function kindsWrittenTo(
  types: TypeQueries,
  body: ts.Block,
  binding: StateBinding,
): { kind: "kinds"; kinds: readonly ValueKind[] } | Extract<UnknownCause, { at: ts.Node }> {
  const written: (ts.Expression | undefined)[] = [binding.initial];
  // The setter's uses other than a call: passed on, it may write anything.
  const escapes: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    if (escapes.length > 0) return;
    if (ts.isIdentifier(node) && node.text === binding.setter) {
      const bound = bindingOf(types, node);
      if (bound?.part === "setter" && bound.binding.call === binding.call) {
        const call = node.parent;
        if (ts.isCallExpression(call) && unwrapped(call.expression) === node) {
          written.push(call.arguments[0]);
        } else if (!ts.isBindingElement(node.parent)) {
          escapes.push(node);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
  const [escape] = escapes;
  if (escape !== undefined) return { kind: "setter-passed-on", at: escape };
  const merged = new Map<string, ValueKind>();
  for (const expression of written) {
    if (expression !== undefined && isUpdater(types, expression)) {
      return { kind: "updater", at: expression };
    }
    const kinds: readonly ValueKind[] | "unknown" =
      expression === undefined
        ? [{ kind: "literal", literal: { value: undefined, label: "undefined" } }]
        : types.valueKindsOf(unwrapped(expression));
    if (kinds === "unknown") return { kind: "untyped-write", at: expression ?? binding.call };
    for (const kind of kinds) mergeKind(merged, kind);
  }
  const kinds = withoutOverlaps([...merged.values()]);
  return kinds === "unknown" ? { kind: "numbers", at: binding.call } : { kind: "kinds", kinds };
}

/**
 * The name of the type that does not resolve, as the code writes it: the first type reference
 * in the `useState<T>` type argument, or in the declaration's annotation, whose type does not
 * resolve; the whole written type when no single reference is found.
 */
function unresolvedName(
  types: TypeQueries,
  binding: StateBinding,
  declaration: ts.VariableDeclaration,
): string | undefined {
  const written = binding.call.typeArguments?.[0] ?? declaration.type;
  if (written === undefined) return undefined;
  let found: ts.TypeReferenceNode | undefined;
  const visit = (node: ts.Node): void => {
    if (found !== undefined) return;
    if (ts.isTypeReferenceNode(node) && types.builtinTypeOf(node, "as-is") === "unresolved") {
      found = node;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(written);
  return (found?.typeName ?? written).getText();
}

function mergeKind(merged: Map<string, ValueKind>, kind: ValueKind): void {
  const key = kind.kind === "literal" ? `literal ${kind.literal.label}` : kind.kind;
  const known = merged.get(key);
  if (known === undefined || kind.kind === "literal" || known.kind === "literal") {
    merged.set(key, kind);
    return;
  }
  const text = unionText([known.text, kind.text]);
  merged.set(
    key,
    kind.kind === "array" && known.kind === "array"
      ? { ...kind, canBeEmpty: kind.canBeEmpty || known.canBeEmpty, text }
      : { ...kind, text },
  );
}

/**
 * The text of a state's one other kind as the code writes it: `AiUsageSummary` from
 * `useState<AiUsageSummary | null>`, where the checker's text spells out what the alias stands for
 * (`z.infer<…>`). Kept as the checker gives it unless one written member is left once `null`,
 * `undefined`, literals, `string`, `boolean` and arrays are set aside.
 */
function writtenTypeTexts(
  binding: StateBinding,
  declaration: ts.VariableDeclaration,
  typeTexts: ReadonlyMap<string, string>,
): ReadonlyMap<string, string> {
  const written = binding.call.typeArguments?.[0] ?? declaration.type;
  if (written === undefined || !typeTexts.has(VALUE)) return typeTexts;
  const plain = new Set(["null", "undefined", "string", "boolean", "true", "false", "number"]);
  const others = unionMembers(written.getText()).filter(
    (member) =>
      !plain.has(member) &&
      !/^["'`\d-]/.test(member) &&
      !member.endsWith("[]") &&
      !member.startsWith("Array<") &&
      !member.includes("\n"),
  );
  const [only] = others;
  return others.length === 1 && only !== undefined
    ? new Map(typeTexts).set(VALUE, only)
    : typeTexts;
}

/**
 * Where a type's text splits into its union's members: at each `|` outside brackets, braces,
 * parentheses, angle brackets and quotes (`("a" | "b")[] | C` is two members). `=>` opens nothing.
 */
function unionMembers(text: string): string[] {
  const members: string[] = [];
  let depth = 0;
  let quote: string | undefined;
  let start = 0;
  for (let at = 0; at < text.length; at++) {
    const char = text.charAt(at);
    if (quote !== undefined) {
      if (char === "\\") at++;
      else if (char === quote) quote = undefined;
    } else if (char === '"' || char === "'" || char === "`") quote = char;
    else if ("([{<".includes(char)) depth++;
    else if (")]}".includes(char) || (char === ">" && text.charAt(at - 1) !== "=")) depth--;
    else if (char === "|" && depth === 0) {
      members.push(text.slice(start, at).trim());
      start = at + 1;
    }
  }
  members.push(text.slice(start).trim());
  return members.filter((member) => member !== "");
}

/** The union of several types' texts: each member once, sorted, a function type in parentheses. */
function unionText(texts: readonly string[]): string {
  const members = [...new Set(texts.flatMap(unionMembers))].sort();
  return members
    .map((member) =>
      members.length > 1 && member.includes("=>") && !member.startsWith("(")
        ? `(${member})`
        : member,
    )
    .join(" | ");
}

/**
 * The kinds as a union type would hold them: a string literal is part of `string`, and its text
 * joins the string's (`` `${number}px` | "auto" ``). A number literal written beside another value
 * cannot be told apart from it (`0` and `count`), so the state is not read. Sorted as
 * `valueKindsOf` sorts.
 */
function withoutOverlaps(kinds: readonly ValueKind[]): readonly ValueKind[] | "unknown" {
  const literalOf = (kind: ValueKind) => (kind.kind === "literal" ? kind.literal : undefined);
  const hasOther = kinds.some((kind) => kind.kind === "other");
  if (
    hasOther &&
    kinds.some((kind) => ["number", "bigint"].includes(typeof literalOf(kind)?.value))
  ) {
    return "unknown";
  }
  const string = kinds.find((kind) => kind.kind === "string");
  const absorbed = kinds.filter(
    (kind) => string !== undefined && typeof literalOf(kind)?.value === "string",
  );
  const kept = kinds
    .filter((kind) => !absorbed.includes(kind))
    .map((kind) =>
      kind === string && absorbed.length > 0
        ? {
            ...kind,
            text: unionText([kind.text, ...absorbed.map((each) => literalOf(each)?.label ?? "")]),
          }
        : kind,
    );
  const keyOf = (kind: ValueKind) =>
    kind.kind === "literal" ? `literal ${kind.literal.label}` : kind.kind;
  return [...kept].sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0));
}

type Lookup = {
  byCall: ReadonlyMap<ts.CallExpression, ComponentState>;
  /** The states' and setters' names: no other identifier can name one, so none is asked about. */
  names: ReadonlySet<string>;
  stateOf: (node: ts.Expression) => ComponentState | undefined;
};

/**
 * The reads with their guards, the setter calls, and the open states: a setter used other than by
 * a call, an updater, or a value a call or a child may change.
 */
function readsOf(types: TypeQueries, body: ts.Block, lookup: Lookup) {
  const sourceFile = body.getSourceFile();
  const open: OpenVariable[] = [];
  const reads: StateRead[] = [];
  const readNodes = new Map<number, ts.Node>();
  const setterCalls = new Map<number, ts.CallExpression>();
  const markOpen = (state: ComponentState, reason: OpenReason, node: ts.Node) => {
    open.push({ variable: state.id, reason, at: locationOf(node) });
  };
  const setterUse = (node: ts.Identifier, state: ComponentState) => {
    const call = node.parent;
    if (ts.isCallExpression(call) && call.expression === node) {
      setterCalls.set(call.getStart(sourceFile), call);
      const [argument] = call.arguments;
      if (argument !== undefined && isUpdater(types, argument)) markOpen(state, "updater", call);
    } else if (!isInDependencyArray(types, node)) {
      // A setter listed as a dependency is not handed out; anywhere else it is.
      markOpen(state, "setter-handed-out", node);
    }
  };
  const use = (node: ts.Node): void => {
    if (!ts.isIdentifier(node) || !lookup.names.has(node.text) || !isRead(node)) return;
    const bound = bindingOf(types, node);
    const state = bound === undefined ? undefined : lookup.byCall.get(bound.binding.call);
    if (bound === undefined || state === undefined) return;
    if (bound.part === "setter") {
      setterUse(node, state);
      return;
    }
    if (node === state.name) return;
    // A read in a dependency array counts: the effect runs again when the value changes.
    const conditions = guardOf(node, lookup.stateOf);
    reads.push({
      variable: state.id,
      guard: conditions.length === 0 ? { kind: "always" } : { kind: "when", conditions },
      at: locationOf(node),
    });
    readNodes.set(node.getStart(sourceFile), node);
    const changed = mayChange(types, node, state);
    if (changed !== undefined) markOpen(state, changed, node);
  };
  const visit = (node: ts.Node): void => {
    use(node);
    ts.forEachChild(node, visit);
  };
  visit(body);
  return { open, reads, readNodes, setterCalls };
}

/** The setter calls inside `nodes`, not counting those in the functions declared there. */
/** A call whose callee is one of `names`: the only calls that can be a setter call of ours. */
function isCallOf(node: ts.Node, names: ReadonlySet<string>): boolean {
  if (!ts.isCallExpression(node)) return false;
  const callee = unwrapped(node.expression);
  return ts.isIdentifier(callee) && names.has(callee.text);
}

/** The calls among `nodes`, outside the functions in them, that write one of our states. */
function setterCallsIn(
  writeOf: (call: ts.CallExpression) => StateWrite | undefined,
  nodes: readonly ts.Node[],
): ts.CallExpression[] {
  const found: ts.CallExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (isFunctionNode(node)) return;
    if (ts.isCallExpression(node) && writeOf(node) !== undefined) found.push(node);
    ts.forEachChild(node, visit);
  };
  nodes.forEach(visit);
  return found;
}

/** The writes of one run: one entry for each path's end, with how it ends. */
type RunEnd = { writes: StateWrite[]; endsBy: MomentEnd; throwsAt?: ts.Node };

/** What the ledger needs from the runs: the writes later ones replace, and the unreachable. */
type Skipped = { overridden: Map<number, Location>; unreachable: Set<number> };

/**
 * The ends of one function's runs. Writes a later write replaces, and setter calls no path
 * reaches, are in no moment: the ledger marks the first with what replaces it, and leaves out
 * the second.
 */
function runEndsOf(
  types: TypeQueries,
  fn: ts.SignatureDeclaration,
  writeOf: (call: ts.CallExpression) => StateWrite | undefined,
  maxRounds: number,
  skipped: Skipped,
): RunEnd[] {
  const ends: RunEnd[] = [];
  const commit = (paths: readonly Path[], endsBy: MomentEnd) => {
    for (const path of paths) if (path.size > 0) ends.push({ writes: [...path.values()], endsBy });
  };
  const walker = new RunWalker({
    types,
    maxRounds,
    writeOf,
    commit,
    overridden: (write, by) => {
      // Only a later write in the file replaces it, as the kernel checks.
      if (by.at.start > write.at.start && !skipped.overridden.has(write.at.start)) {
        skipped.overridden.set(write.at.start, by.at);
      }
    },
    unreachable: (nodes) => {
      for (const call of setterCallsIn(writeOf, nodes)) skipped.unreachable.add(call.getStart());
    },
  });
  const body = "body" in fn ? fn.body : undefined;
  if (body === undefined) return ends;
  try {
    const flow = ts.isBlock(body)
      ? walker.statements(body.statements, [EMPTY_PATH])
      : walker.expression(body, [EMPTY_PATH]);
    const jumps = [...flow.broke, ...flow.continued].map((jump) => jump.path);
    commit([...flow.normal, ...flow.returned, ...jumps], "return");
    for (const path of flow.thrown) {
      const throwsAt = walker.throwSiteOf(path);
      if (path.size > 0) {
        ends.push({
          writes: [...path.values()],
          endsBy: "throw",
          ...(throwsAt === undefined ? {} : { throwsAt }),
        });
      }
    }
    return ends;
  } catch (error) {
    if (!(error instanceof TooManyPaths)) throw error;
    // Each write on its own: a run cut into more moments only adds combinations.
    const each: RunEnd[] = [];
    forEachOwn(fn, (node) => {
      const write = ts.isCallExpression(node) ? writeOf(node) : undefined;
      if (write !== undefined) each.push({ writes: [write], endsBy: "run-end" });
    });
    return each;
  }
}

/**
 * The `useState` values of one component as a state model; undefined with fewer than two.
 * `maxRounds` is how many rounds a loop body is followed before the component is not checked.
 */
export function extractComponent(
  types: TypeQueries,
  component: ts.SignatureDeclaration,
  maxRounds: number = MAX_ROUNDS,
): ExtractedComponent | NotExtracted | undefined {
  const body = "body" in component ? component.body : undefined;
  if (body === undefined || !ts.isBlock(body) || stateShapes(body) < 2) return undefined;
  const { states, unknownStates } = statesOf(types, body);
  if (states.length + unknownStates.length < 2) return undefined;
  try {
    return extracted(types, component, body, { states, unknownStates, maxRounds });
  } catch (error) {
    if (!(error instanceof LoopDoesNotSettle)) throw error;
    const sourceFile = component.getSourceFile();
    const line = sourceFile.getLineAndCharacterOfPosition(error.loop.getStart(sourceFile)).line;
    return {
      kind: "not-checked",
      states,
      reason: `the loop at line ${String(line + 1)} has more paths than the rule follows`,
    };
  }
}

function extracted(
  types: TypeQueries,
  component: ts.SignatureDeclaration,
  body: ts.Block,
  found: {
    states: readonly ComponentState[];
    unknownStates: readonly UnknownState[];
    maxRounds: number;
  },
): ExtractedComponent {
  const { states, unknownStates, maxRounds } = found;
  const sourceFile = component.getSourceFile();
  const name = declaredName(component) ?? "component";
  const byCall = new Map(states.map((state) => [state.binding.call, state]));
  const stateOf = (node: ts.Expression): ComponentState | undefined => {
    const value = unwrapped(node);
    if (!ts.isIdentifier(value)) return undefined;
    const bound = bindingOf(types, value);
    return bound?.part === "state" ? byCall.get(bound.binding.call) : undefined;
  };
  const names = new Set(states.flatMap((state) => [state.binding.state, state.binding.setter]));
  const { open, reads, readNodes, setterCalls } = readsOf(types, body, { byCall, names, stateOf });

  // The runs: the render body, each effect, its cleanups, and every other function (a handler).
  const effectRuns = new Map<ts.Node, MomentLabel>();
  for (const effect of effectsOf(types, component)) {
    effectRuns.set(effect.callback, "effect");
    for (const cleanup of cleanupsOf(types, effect).functions) effectRuns.set(cleanup, "cleanup");
  }
  const writeOf = (call: ts.CallExpression): StateWrite | undefined => {
    const set = isCallOf(call, names) ? setterCall(types, call) : undefined;
    const state = set === undefined ? undefined : byCall.get(set.binding.call);
    if (state === undefined) return undefined;
    const [argument] = call.arguments;
    const updater = argument !== undefined && isUpdater(types, argument);
    return {
      variable: state.id,
      value: updater ? { kind: "unknown" } : writtenValue(types, argument, state.classes),
      at: locationOf(call),
      trust: argument === undefined ? { kind: "typed" } : trustOf(types, argument, state.name),
    };
  };
  const moments: Moment[] = [];
  const momentNodes = new Map<string, { node: ts.Node; throws: boolean }>();
  const seenMoments = new Set<string>();
  const skipped: Skipped = { overridden: new Map(), unreachable: new Set() };
  for (const fn of functionsIn(component)) {
    const run = runOf(types, fn, component, effectRuns);
    for (const end of runEndsOf(types, fn, writeOf, maxRounds, skipped)) {
      const writes = [...end.writes].sort((left, right) => left.at.start - right.at.start);
      const [first] = writes;
      const key = JSON.stringify([
        writes.map((write) => [write.variable, write.value, write.at.start]),
        end.endsBy,
      ]);
      if (first === undefined || seenMoments.has(key)) continue;
      seenMoments.add(key);
      const id = `${run.name}@${String(first.at.start)}#${String(moments.length)}`;
      moments.push({
        id,
        label: run.label,
        name: run.name,
        at: first.at,
        writes,
        endsBy: end.endsBy,
      });
      const last = writes[writes.length - 1] ?? first;
      const node = end.throwsAt ?? setterCalls.get(last.at.start);
      if (node !== undefined) momentNodes.set(id, { node, throws: end.throwsAt !== undefined });
    }
  }

  const initialWrites = states.map((state): StateWrite => {
    const initial = state.binding.initial;
    // A lazy initializer with a body: its result is not read.
    const lazyBlock =
      initial !== undefined && (ts.isArrowFunction(initial) || ts.isFunctionExpression(initial));
    return {
      variable: state.id,
      value: lazyBlock ? { kind: "unknown" } : writtenValue(types, initial, state.classes),
      at: locationOf(state.binding.call),
      trust: initial === undefined ? { kind: "typed" } : trustOf(types, initial, state.name),
    };
  });
  // The ledger: every setter call a path reaches, with what replaces it when a later write does.
  const writeSites = [...setterCalls.entries()].flatMap(([offset, call]) => {
    const write = skipped.unreachable.has(offset) ? undefined : writeOf(call);
    const overriddenBy = skipped.overridden.get(offset);
    if (write === undefined) return [];
    return [
      {
        variable: write.variable,
        at: write.at,
        ...(overriddenBy === undefined ? {} : { overriddenBy }),
      },
    ];
  });
  const model: StateModel = {
    scope: `${sourceFile.fileName}#${name}`,
    variables: states.map((state) => ({
      id: state.id,
      name: state.binding.state,
      declaredAt: locationOf(state.name),
      classes: state.classes,
    })),
    initial: { id: "initial", at: locationOf(component), writes: initialWrites },
    moments,
    reads: { kind: "given", reads },
    open,
    writeSites,
  };
  return {
    kind: "extracted",
    component,
    name,
    model,
    states,
    unknownSetWithOthers: setWithOthers(types, body, states, unknownStates),
    setterCalls,
    momentNodes,
    readNodes,
  };
}

/** `setCount((count) => count + 1)`, or a function passed by name. */
function isUpdater(types: TypeQueries, argument: ts.Expression): boolean {
  const value = unwrapped(argument);
  return ts.isArrowFunction(value) || ts.isFunctionExpression(value) || types.isCallable(value);
}

/**
 * Whether a read of an array state lets its contents change, so its empty and non-empty classes
 * no longer follow the writes: a mutating method, an assignment into it, or a call or a child
 * that may change it.
 */
function mayChange(
  types: TypeQueries,
  node: ts.Identifier,
  state: ComponentState,
): OpenReason | undefined {
  if (!state.classes.some((stateClass) => stateClass.id === EMPTY_ARRAY)) return undefined;
  const parent = node.parent;
  if (
    ts.isPropertyAccessExpression(parent) &&
    parent.expression === node &&
    ts.isCallExpression(parent.parent) &&
    parent.parent.expression === parent &&
    MUTATING_METHODS.has(parent.name.text)
  ) {
    return "value-mutated";
  }
  if (
    (ts.isElementAccessExpression(parent) || ts.isPropertyAccessExpression(parent)) &&
    parent.expression === node &&
    ts.isBinaryExpression(parent.parent) &&
    parent.parent.left === parent &&
    parent.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken
  ) {
    return "value-mutated";
  }
  if (ts.isJsxExpression(parent) && ts.isJsxAttribute(parent.parent)) {
    return types.propIsDeeplyReadonly(parent.parent) ? undefined : "value-escapes";
  }
  if (ts.isCallExpression(parent) && parent.expression !== node) {
    const index = parent.arguments.indexOf(node);
    if (
      setterCall(types, parent) !== undefined ||
      reactName(types, calleeName(parent.expression)) !== undefined
    ) {
      return undefined;
    }
    return index >= 0 && types.callMayChange(parent, index) ? "value-escapes" : undefined;
  }
  return undefined;
}

/** The states left out of the model that a function sets together with a state in the model. */
function setWithOthers(
  types: TypeQueries,
  body: ts.Node,
  states: readonly ComponentState[],
  unknownStates: readonly UnknownState[],
): UnknownState[] {
  if (unknownStates.length === 0 || states.length === 0) return [];
  const known = new Set(states.map((state) => state.binding.call));
  const unknown = new Map(unknownStates.map((state) => [state.binding.call, state]));
  const byFunction = new Map<ts.Node, { known: boolean; unknown: Set<UnknownState> }>();
  const setters = new Set([...states, ...unknownStates].map((state) => state.binding.setter));
  const visit = (node: ts.Node): void => {
    const set = isCallOf(node, setters) ? setterCall(types, node) : undefined;
    const owner = set === undefined ? undefined : enclosingFunction(node);
    if (set !== undefined && owner !== undefined) {
      const entry = byFunction.get(owner) ?? { known: false, unknown: new Set<UnknownState>() };
      if (known.has(set.binding.call)) entry.known = true;
      const left = unknown.get(set.binding.call);
      if (left !== undefined) entry.unknown.add(left);
      byFunction.set(owner, entry);
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
  const found = new Set<UnknownState>();
  for (const entry of byFunction.values()) {
    if (entry.known) entry.unknown.forEach((state) => found.add(state));
  }
  return unknownStates.filter((state) => found.has(state));
}
