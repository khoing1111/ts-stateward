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

/** The hooks that take a dependency array as their second argument. */
export const DEPENDENCY_HOOKS: ReadonlySet<string> = new Set([
  "useEffect",
  "useLayoutEffect",
  "useInsertionEffect",
  "useMemo",
  "useCallback",
]);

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

/** The name a global call is made by: `setTimeout` in `setTimeout(…)` and `window.setTimeout(…)`. */
function globalCallee(call: ts.CallExpression): ts.Identifier | undefined {
  const callee = unwrapped(call.expression);
  return ts.isIdentifier(callee)
    ? callee
    : ts.isPropertyAccessExpression(callee) &&
        ts.isIdentifier(callee.expression) &&
        ts.isIdentifier(callee.name) &&
        ["window", "globalThis", "self"].includes(callee.expression.text)
      ? callee.name
      : undefined;
}

/** `setTimeout` for `setTimeout(…)` and `window.setTimeout(…)`. */
export function globalCallName(types: TypeQueries, call: ts.CallExpression): string | undefined {
  const name = globalCallee(call);
  // Read from the declaration: a project's or a package's `setTimeout` is not the platform's.
  return name !== undefined && types.isPlatformName(name) ? name.text : undefined;
}

/**
 * A global call of one of `names` that a package outside the platform declares (`setInterval`
 * from a package's `declare global`): its name and those packages. The call cannot be read as the
 * platform's until the config's `platform` lists them. Undefined for any other call.
 */
export function packageGlobalCall(
  types: TypeQueries,
  call: ts.CallExpression,
  names: ReadonlySet<string>,
  ownPackage: string | undefined,
): { name: string; packages: readonly string[] } | undefined {
  const name = globalCallee(call);
  if (name === undefined || !names.has(name.text) || types.isPlatformName(name)) return undefined;
  const packages = types.globalPackagesOf(name).filter((one) => one !== ownPackage);
  return packages.length === 0 ? undefined : { name: name.text, packages };
}

/**
 * "not checked" for a call `packageGlobalCall` found: what is not checked, and the `platform` line
 * that makes the call the platform's.
 */
export function packageGlobalUnknown(
  found: { name: string; packages: readonly string[] },
  what: string,
): { message: string; hint: string } {
  const names = found.packages.map((one) => `\`${one}\``).join(" and ");
  const listed = found.packages.map((one) => JSON.stringify(one)).join(", ");
  return {
    message: `not checked: ${what}: \`${found.name}\` is declared by ${names}, not the platform`,
    hint: `if ${names} gives the platform's \`${found.name}\`, add it to \`platform\` in the config: \`platform: [${listed}]\``,
  };
}
