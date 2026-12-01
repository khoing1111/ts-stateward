// A copy of the parts of @stateward/plugin-react's react.ts that this rule uses: a pack depends on
// core only (SW3), so the two packs do not share code.
import ts from "@stateward/core/typescript";
import type { TypeQueries } from "@stateward/core";

/** The packages React's own functions are declared in: the runtime, or its types. */
const REACT_PACKAGES: ReadonlySet<string> = new Set(["react", "@types/react"]);

/**
 * A render-stability hint with the way the React Compiler adds: it would memoize the value, and
 * only the config can say that it builds the file (a dependency in package.json does not).
 */
export function withCompilerWay(hint: string): string {
  const way = "- or, if the React Compiler compiles this file, set `reactCompiler: true`";
  return hint.startsWith("one of\n") ? `${hint}\n${way}` : `one of\n- ${hint}\n${way}`;
}

/** The hooks whose result keeps its identity between renders (a setter, a ref, a memoized value). */
export const STABLE_HOOKS: ReadonlySet<string> = new Set([
  "useCallback",
  "useMemo",
  "useRef",
  "useState",
  "useReducer",
  "useContext",
  "useId",
  "useTransition",
  "useDeferredValue",
  "useSyncExternalStore",
  "useActionState",
  "useOptimistic",
  "useEffectEvent",
]);

/** The name a node is declared with in React (`useEffect`, `memo`, `Provider`), or undefined. */
export function reactName(types: TypeQueries, node: ts.Node): string | undefined {
  const symbol = types.symbolAt(node);
  if (symbol === undefined) return undefined;
  const declaration = types.declarationOf(symbol);
  if (declaration === undefined) return undefined;
  const owner = types.packageOf(declaration.file);
  return owner !== undefined && REACT_PACKAGES.has(owner) ? symbol.name : undefined;
}

/** The node that names what a call calls: `useEffect` in `useEffect(…)` and `React.useEffect(…)`. */
export function calleeName(expression: ts.Expression): ts.Node {
  const callee = unwrapped(expression);
  return ts.isPropertyAccessExpression(callee) ? callee.name : callee;
}

/** An expression without parentheses, `as`, `satisfies` and `!`. */
export function unwrapped(expression: ts.Expression): ts.Expression {
  let current = expression;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isTypeAssertionExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

/** Whether a call is React's `name` (`memo(…)`, `React.memo(…)`). */
export function isReactCall(types: TypeQueries, node: ts.Node, name: string): boolean {
  const inner = ts.isExpression(node) ? unwrapped(node) : node;
  return ts.isCallExpression(inner) && reactName(types, calleeName(inner.expression)) === name;
}
