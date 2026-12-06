import ts from "@stateward/core/typescript";
import { defineRule, matchesName, option } from "@stateward/core";
import type { FileContext } from "@stateward/core";
import { isReactCall, reactName, unwrapped, withCompilerWay } from "./react.js";
import { notStable, whyNote } from "./stable-messages.js";
import { markContextReferences } from "../context-reads.js";
import { STABLE, StableScope } from "./stable.js";
import { fitted, shorten } from "./text.js";
import { RenderScope, isFunctionLike, renderFunctionOf, type Fresh, type Value } from "./value.js";

/** How a message names a kind of value: "a new function", "a new object". */
function noun(what: Fresh): string {
  return what === "function" ? "function" : what === "array" ? "array" : "object";
}

/** The hook that keeps a value of this kind between renders. */
function wrapper(what: Fresh): string {
  return what === "function" ? "useCallback" : "useMemo";
}

const EXPLAIN = `# react-context/provider-value-changes-every-render

Reports a Provider whose value is a new object, array or function on every render, which re-renders every reader of the context; for a context stated \`Stable\`, any value that can change is an error.

\`\`\`tsx example-bad
import { createContext, useState, type ReactNode } from "react";

type Theme = { theme: string; setTheme: (theme: string) => void };
const ThemeContext = createContext<Theme | undefined>(undefined);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState("light");
  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>;
}
\`\`\`

Wrap the value in \`useMemo\`, with what it reads as dependencies:

\`\`\`tsx example-good
import { createContext, useMemo, useState, type ReactNode } from "react";

type Theme = { theme: string; setTheme: (theme: string) => void };
const ThemeContext = createContext<Theme | undefined>(undefined);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState("light");
  const value = useMemo(() => ({ theme, setTheme }), [theme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
\`\`\`

Use \`useCallback\` for a function. No quick fix makes the change. When the value reads something that is itself new on every render (a function declared in the component, an object in a \`const\`), a \`useMemo\` would list it as a dependency and run on every render too: the fix line names it, and says to make it stable first, where it is created. When the value reads the parameters of a function inside the component (a \`.map\` callback, a render prop), no hook can be called there: the fix line says to move the item into a component that takes them as props, and to use \`useMemo\` in it.

## Why it matters

React re-renders every component that reads a context when the Provider's \`value\` changes identity. \`value={{ theme, setTheme }}\` is a new object on every render of \`ThemeProvider\`, so every reader re-renders with it, and every effect that depends on the context runs again, even when \`theme\` did not change.

## What it does not catch

It reads \`<Ctx.Provider value={…}>\`, and \`<Ctx value={…}>\` for a context from \`createContext\` (React 19), whose value is an object or array literal, an inline function or \`new X()\`, written in the prop or in a \`const\` of the component. It does not report:

- a value from a hook of the project (\`value={useCartState()}\`);
- a value built from a prop the parent passes inline (\`<ThemeProvider onChange={() => …}>\`): the rule reads one file at a time, and those props are the parent's;
- \`<Ctx value>\` for a context made by a helper other than React's \`createContext\`: only its \`<Ctx.Provider>\` form is recognised;
- apps built with the React Compiler, when the \`reactCompiler\` option says so: the compiler keeps the value stable. stateward does not guess it from \`package.json\`, since a dependency does not say that the compiler builds a given file. A context stated \`Stable\` is still proven from the code, since the compiler can skip a component.

## Getting the best from it

### A context stated \`Stable\`

Some contexts hold a value that never changes, such as a context of actions (\`add\`, \`remove\`) kept apart from the state they change. Add \`Stable\` to the type of such a context, and the rule then proves that its Provider's value never changes: it must be built only from setters, a \`dispatch\`, refs, module constants, state whose setter is never used (\`const [store] = useState(createStore)\`), and \`useMemo\` or \`useCallback\` whose dependencies are all of those and list everything it reads that can change (state or a prop read in the callback but missing from the list keeps its first value, so it is not proven). A value built from state that is set, from props, a module \`let\` that its file assigns again, a property of a module \`const\` that its file assigns (\`holder.current = …\`), or a new literal is an error that names the cause. A property of a module holder is read only when every write to it is in sight: a \`readonly\` property, or a property of a \`const\` object written in place in the same file, not exported and used only through its properties; a holder another file declares, a class instance, or a holder used whole (\`const h = holder\`, \`Object.assign(holder, …)\`) is not checked.

The proof lists every value the value is built from and reads each one. It reads the names a \`useMemo\` or \`useCallback\` callback uses, written in place or named (\`useCallback(handler, [])\`, \`useMemo(build, [])\` with a function of the component), through the local helper functions it calls (\`const helper = () => onSave(user)\`), the object literals and nested closures inside them, and the arguments of a call that makes a \`const\` it reads (\`makeHelper(onSave)\`). Each read is a value that never changes (fine); a value that can change and the list names (the value then changes: the error above); or a value that can change and the list leaves out: "\`helper\` reads \`onSave\`, which the \`useCallback\` does not list". A function from another module reads nothing of the component. Every reference to the context is read, or listed as "not checked" at its place: a Provider whose \`value\` the rule reads is read, a reader is not about the value, and another name for the context or its Provider (\`const Prov = Actions.Provider\`), or either passed to a call (\`createElement(Actions.Provider, …)\`), is not checked. The fix line offers a \`useMemo\` only when what the value reads never changes. Everything else is not checked, and \`stateward guarantees\` says so instead of "proven" (never an error, since nothing shows the value changes): the result of a function stateward cannot read (\`const actions = makeActions()\`), the result of a hook of the project (\`value={useActions()}\`) or of a package's hook whose documentation does not say it keeps its identity, a dependency list that is not an array written in place, a callback that is not a function written in place or declared in the component, a \`value\` given through a spread of props, and a Provider outside a component.

\`\`\`ts
// guarantees.ts: add the type if it is not there yet
export type Stable<T = unknown> = T & { readonly "__guarantee:stable"?: true };

// actions.tsx
const CartActions: Context<Actions> & Stable = createContext<Actions>(NO_ACTIONS);
\`\`\`

\`\`\`text
error[react-context/provider-value-changes-every-render]: \`CartActions\` is stated \`Stable\`, but its value changes when \`items\` changes
\`\`\`

The readers of such a context never re-render because of it. Without \`Stable\`, a value that changes with its data is correct and is not reported; only a new value on every render is a warning.

## Turn it on or off

A new value for a context that states nothing is a warning; a broken \`Stable\` is an error.

\`\`\`ts
rules: { "react-context/provider-value-changes-every-render": "off" } // or "warning"
rules: { "react-context/provider-value-changes-every-render": ["error", { ignore: ["ToastContext"] }] } // a context with few readers
\`\`\`
`;

/** The context a JSX tag provides: its expression (`ThemeContext`), or undefined. */
function providedContext(
  ctx: FileContext,
  tag: ts.JsxTagNameExpression,
): ts.Expression | undefined {
  if (ts.isPropertyAccessExpression(tag) && tag.name.text === "Provider") {
    return reactName(ctx.types, tag.name) === "Provider" ? tag.expression : undefined;
  }
  if (!ts.isIdentifier(tag)) return undefined;
  const symbol = ctx.types.symbolAt(tag);
  const declaration = symbol === undefined ? undefined : ctx.types.declarationOf(symbol);
  const node = declaration?.node;
  return node !== undefined &&
    ts.isVariableDeclaration(node) &&
    node.initializer !== undefined &&
    isReactCall(ctx.types, node.initializer, "createContext")
    ? tag
    : undefined;
}

/** The names a value reads from the component it is written in, in order, each once. */
function readNames(expression: ts.Node, scope: RenderScope): string[] {
  const names: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && !names.includes(node.text)) {
      const parent = node.parent;
      const isKey =
        (ts.isPropertyAssignment(parent) && parent.name === node) ||
        (ts.isPropertyAccessExpression(parent) && parent.name === node);
      const declared = isKey ? undefined : scope.declarationOf(node);
      if (
        declared !== undefined &&
        scope.isLocal(declared) &&
        !(declared.pos >= expression.pos && declared.end <= expression.end)
      ) {
        // `{ ...props }` is a new object every render: depend on what is read from it
        // (`props.name`), not on `props` (real-world corpus, bulletproof-react's form).
        const dependency =
          ts.isBindingElement(declared) &&
          declared.dotDotDotToken !== undefined &&
          ts.isPropertyAccessExpression(parent) &&
          parent.expression === node
            ? `${node.text}.${parent.name.text}`
            : node.text;
        if (!names.includes(dependency)) names.push(dependency);
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(expression);
  return names;
}

/**
 * The names a value reads from a function nested in the component (a `.map` callback, a render
 * prop), in order, each once: a hook cannot be called there, so the value cannot be memoized in
 * place.
 */
function nestedReads(expression: ts.Node, scope: RenderScope): string[] {
  const names: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && !names.includes(node.text)) {
      const parent = node.parent;
      const isKey =
        (ts.isPropertyAssignment(parent) && parent.name === node) ||
        (ts.isPropertyAccessExpression(parent) && parent.name === node);
      const declared = isKey ? undefined : scope.declarationOf(node);
      if (
        declared !== undefined &&
        scope.isLocal(declared) &&
        !(declared.pos >= expression.pos && declared.end <= expression.end) &&
        inNestedFunction(declared, scope.fn)
      ) {
        names.push(node.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(expression);
  return names;
}

/** Whether a declaration is in a function nested in `fn` (its parameters included). */
function inNestedFunction(declared: ts.Node, fn: ts.Node): boolean {
  for (let current = declared.parent; current !== fn; current = current.parent) {
    if (ts.isSourceFile(current)) return false;
    if (isFunctionLike(current)) return true;
  }
  return false;
}

/** `ItemProvider` for `ItemContext`: the component the example extracts. */
function providerName(context: string): string {
  const base = (context.split(".").pop() ?? context).replace(/Context$/, "");
  return `${base.length === 0 ? "Value" : base}Provider`;
}

/** The node that spans exactly `at`, if any. */
function nodeAt(
  sourceFile: ts.SourceFile,
  at: { start: number; end: number },
): ts.Node | undefined {
  let found: ts.Node | undefined;
  const visit = (node: ts.Node): void => {
    if (found !== undefined || node.end < at.start || node.pos > at.end) return;
    if (node.getStart(sourceFile) === at.start && node.end === at.end) {
      found = node;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

/** `themeValue` for `ThemeContext`: the name the example gives the memoized value. */
function valueName(context: string): string {
  const base = (context.split(".").pop() ?? context).replace(/Context$/, "");
  return base.length === 0 ? "value" : `${base.charAt(0).toLowerCase()}${base.slice(1)}Value`;
}

/** A name the value reads that is itself new every render, and where it is made. */
type UnstableInput = { name: string; value: Extract<Value, { kind: "fresh" }>; node: ts.Node };

/**
 * The names a value reads from the component that are created anew on every render: a plain
 * function in the body, an inline function, object or array in a `const`. A `useMemo` of the
 * value would list them as dependencies and so run on every render too.
 */
function unstableInputs(
  created: ts.Node,
  scope: RenderScope,
  sourceFile: ts.SourceFile,
): UnstableInput[] {
  const found: UnstableInput[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && !found.some((input) => input.name === node.text)) {
      const parent = node.parent;
      const isKey =
        (ts.isPropertyAssignment(parent) && parent.name === node) ||
        (ts.isPropertyAccessExpression(parent) && parent.name === node);
      const declared = isKey ? undefined : scope.declarationOf(node);
      if (
        declared !== undefined &&
        scope.isLocal(declared) &&
        !(declared.pos >= created.pos && declared.end <= created.end)
      ) {
        const value = scope.valueOf(node);
        if (value.kind === "fresh") {
          found.push({ name: node.text, value, node: nodeAt(sourceFile, value.at) ?? declared });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(created);
  return found;
}

/** The most unstable inputs a hint names; the rest are counted. */
const MAX_INPUTS = 2;

/**
 * The fix when the value reads names that are new every render: stabilise those first, each with
 * its own hook where it is created, in the developer's names. No `useMemo` snippet: with those
 * inputs as dependencies it would do nothing.
 */
function inputsHint(inputs: readonly UnstableInput[]): string {
  const shown = inputs.slice(0, MAX_INPUTS);
  const more = inputs.length - shown.length;
  const rest = more > 0 ? ` (and ${String(more)} more)` : "";
  const hooks = new Set(shown.map((input) => wrapper(input.value.what)));
  const [only] = hooks;
  const they = inputs.length > 1 ? "they are" : "it is";
  return fitted((cut) => {
    const name = (input: UnstableInput): string => `\`${cut.name(input.name)}\``;
    const line = (input: UnstableInput): string => String(input.value.at.line);
    const step =
      hooks.size === 1 && only !== undefined
        ? `stabilise ${shown.map(name).join(" and ")}${rest} first (\`${only}\`${
            shown.length > 1
              ? `, lines ${shown.map(line).join(", ")}`
              : ` where it is created, line ${shown.map(line).join("")}`
          })`
        : `stabilise ${shown
            .map(
              (input) => `${name(input)} (\`${wrapper(input.value.what)}\`, line ${line(input)})`,
            )
            .join(" and ")}${rest} first`;
    return `${step}: ${they} new every render, so a memo of the value would be new too`;
  });
}

/** The fix line, with the memoized value written out when the literal is short. */
function hintFor(
  context: string,
  value: Extract<Value, { kind: "fresh" }>,
  inline: ts.Expression,
  scope: RenderScope,
  sourceFile: ts.SourceFile,
): { hint: string; inputs: readonly UnstableInput[] } {
  const hook = wrapper(value.what);
  const created = value.label === null ? inline : (nodeAt(sourceFile, value.at) ?? inline);
  const nested = nestedReads(created, scope);
  if (nested.length > 0 || (value.label !== null && inNestedFunction(created, scope.fn))) {
    const hint = fitted((cut) => {
      const props =
        nested.length === 0
          ? "…"
          : nested.map((name) => `${cut.name(name)}={${cut.name(name)}}`).join(" ");
      return `extract the item into a component (e.g. \`<${cut.name(providerName(context))} ${props}>\`) and memoize the value there`;
    });
    return { hint, inputs: [] };
  }
  const inputs = unstableInputs(created, scope, sourceFile);
  if (inputs.length > 0) return { hint: inputsHint(inputs), inputs };
  const reads = readNames(inline, scope);
  if (value.label !== null) {
    const hint = fitted(
      (cut) =>
        `wrap \`${cut.name(value.label ?? "")}\` in \`${hook}\` where it is created (line ${String(value.at.line)})`,
    );
    return { hint, inputs };
  }
  const text = inline.getText(sourceFile).replace(/\s+/g, " ");
  const name = valueName(context);
  const body = value.what === "object" && ts.isObjectLiteralExpression(inline) ? `(${text})` : text;
  const code =
    value.what === "function"
      ? `const ${name} = useCallback(${text}, [${reads.join(", ")}]);`
      : `const ${name} = useMemo(() => ${body}, [${reads.join(", ")}]);`;
  const head = `wrap it in \`${hook}\` and pass that:`;
  const hint =
    code.length + 4 <= 100 ? `${head}\n    ${code}` : `${head} \`const ${name} = ${hook}(…)\``;
  return { hint, inputs };
}

/** The note at the context's declaration, which says where the trait is stated. */
function statedNote(
  ctx: FileContext,
  provided: ts.Expression,
  context: string,
): { node: ts.Node; message: string }[] {
  const name = ts.isPropertyAccessExpression(provided) ? provided.name : provided;
  const symbol = ctx.types.symbolAt(name);
  const declaration = symbol === undefined ? undefined : ctx.types.declarationOf(symbol);
  // Only a declaration in this file can be a note of a file rule.
  if (declaration?.file !== ctx.file) return [];
  return [
    {
      node: declaration.node,
      message: `\`${shorten(context)}\` is stated \`Stable\`: its value never changes`,
    },
  ];
}

export const providerValueChangesEveryRender = defineRule({
  kind: "file",
  meta: {
    description:
      "Reports a Provider whose value is a new object, array or function on every render, which re-renders every reader of the context; for a context stated `Stable`, any value that can change is an error.",
    summary:
      "a Provider given a new object or function on every render, or a value that can change for a context stated `Stable`",
    defaultSeverity: "error",
    tier: "core",
    group: "providers",
    proves: { traits: ["stable"], made: ["stable"] },
    needsTypes: { library: "React", modules: ["react"] },
    options: {
      ignore: option.strings({
        default: [],
        description:
          "Contexts (names or globs) whose readers are few or cheap, so a new value each render is fine. Not for a context stated `Stable`: it is always checked.",
      }),
      reactCompiler: option.boolean({
        default: false,
        description:
          "The React Compiler builds this project: it memoizes a value written in the render, so a Provider's value keeps its identity and is not reported. A context stated `Stable` is still proven from the code. stateward does not read the build config.",
      }),
    },
    explain: EXPLAIN,
  },
  check(ctx) {
    const compiled = ctx.options.reactCompiler;
    const { sourceFile } = ctx;
    const scopes = new Map<ts.Node, RenderScope>();
    const stableScopes = new Map<ts.Node, StableScope>();
    // The Providers of contexts stated `Stable` whose value this check reads.
    const values = new Set<ts.Node>();
    const visit = (node: ts.Node): void => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const provided = providedContext(ctx, node.tagName);
        const context = provided?.getText(sourceFile);
        const stated = provided !== undefined && ctx.types.guaranteesOf(provided).includes(STABLE);
        const attribute = node.attributes.properties.find(
          (property): property is ts.JsxAttribute =>
            ts.isJsxAttribute(property) &&
            ts.isIdentifier(property.name) &&
            property.name.text === "value",
        );
        const init = attribute?.initializer;
        if (
          context !== undefined &&
          // `ignore` leaves a context stated `Stable` alone no more than any setting.
          (stated || !matchesName(context, ctx.options.ignore)) &&
          init !== undefined &&
          ts.isJsxExpression(init) &&
          init.expression !== undefined
        ) {
          const fn = renderFunctionOf(node);
          if (fn !== undefined && stated) {
            values.add(node);
            let scope = stableScopes.get(fn);
            if (scope === undefined) {
              scope = new StableScope(ctx.types, fn);
              stableScopes.set(fn, scope);
            }
            const { why } = scope.check(init.expression);
            if (why !== undefined) {
              ctx.report({
                ...notStable(context, why),
                // Against the context's declaration, wherever the Provider is (another file, `<S value>`).
                against:
                  ctx.types.symbolAt(
                    ts.isPropertyAccessExpression(provided) ? provided.name : provided,
                  ) ?? true,
                node: init.expression,
                related: [
                  ...(why.node === init.expression
                    ? []
                    : [{ node: why.node, message: whyNote(why) }]),
                  ...statedNote(ctx, provided, context),
                ],
              });
            }
          } else if (fn !== undefined && !compiled) {
            let scope = scopes.get(fn);
            if (scope === undefined) {
              scope = new RenderScope(ctx.types, sourceFile, fn);
              scopes.set(fn, scope);
            }
            const expression = unwrapped(init.expression);
            const value = scope.valueOf(expression);
            if (value.kind === "fresh") {
              const fix = hintFor(context, value, expression, scope, sourceFile);
              ctx.report({
                message: fitted(
                  (cut) =>
                    `\`${cut.name(context)}\` value is a new ${noun(value.what)} every render: all its readers re-render`,
                ),
                hint: withCompilerWay(fix.hint),
                // The error is for a context stated `Stable`; this one is a cost, not a broken promise.
                severity: "warning",
                node: init.expression,
                related: [
                  ...(value.label === null
                    ? []
                    : [
                        {
                          node: nodeAt(sourceFile, value.at) ?? expression,
                          message: `\`${shorten(value.label)}\` is created on every render`,
                        },
                      ]),
                  ...fix.inputs.map((input) => ({
                    node: input.node,
                    message: `\`${shorten(input.name)}\` is created on every render`,
                  })),
                ],
              });
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    markContextReferences(ctx, STABLE, { values });
  },
});
