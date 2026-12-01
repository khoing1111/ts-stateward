import { defineRule, offByDefaultText } from "@stateward/core";
import ts from "@stateward/core/typescript";
import type { FileContext, SignalParameter, OffByDefault } from "@stateward/core";
import { functionName, isConst, isFunctionLike, oneLine, withoutParentheses } from "./syntax.js";
import type { FunctionLike } from "./syntax.js";

/** A signal in scope: how the code reads it, and the function whose cancellation it carries. */
type Signal = { readonly text: string; readonly owner: string | undefined };

/** A `const` signal, and the block it is declared in. */
type Local = Signal & { readonly block: ts.Node };

/** The signals a function holds, innermost scope last. */
type Scope = { readonly param: Signal | undefined; readonly locals: Local[] };

/** What the call gives the callee where it takes a signal. */
type Given =
  | { readonly kind: "passed" }
  | { readonly kind: "none"; readonly options: ts.Expression | undefined }
  | { readonly kind: "unreadable"; readonly carrier: ts.Node; readonly reason: string };

const OPTIONAL = "its `signal` is optional in its type";

/** Why a value that may carry a signal cannot be read: its `signal` is optional, or set elsewhere. */
function carrierReason(ctx: FileContext, carrier: ts.Expression): string {
  return ctx.types.hasDefinedProperty(carrier, "signal")
    ? "it is built outside the call"
    : OPTIONAL;
}

const SIGNAL_TYPE = "AbortSignal";

function isSignalTyped(ctx: FileContext, node: ts.Node): boolean {
  return ctx.types.platformTypeOf(node) === SIGNAL_TYPE;
}

/** Whether a value's type declares a `signal` property that is a signal, required or not. */
function hasSignalProperty(ctx: FileContext, node: ts.Node): boolean {
  return (ctx.types.propertyTypesOf(node) ?? []).some(
    (property) => property.name === "signal" && property.platform === SIGNAL_TYPE,
  );
}

/**
 * Whether a parameter's `signal` property is the function's signal: a required `AbortSignal`
 * (`ctx: { signal: AbortSignal }`, a `Request`), or an optional one in the function's own options
 * type (`opts: { signal?: AbortSignal }`). The optional `signal` of a platform options type
 * (`init: RequestInit`) is options passed through, not the function's signal.
 */
function holdsSignal(ctx: FileContext, node: ts.Node): boolean {
  const own = ctx.types.platformTypeOf(node) === undefined;
  return (ctx.types.propertyTypesOf(node) ?? []).some(
    (property) =>
      property.name === "signal" &&
      property.platform === SIGNAL_TYPE &&
      (own || (!property.optional && !property.nullish)),
  );
}

/** The signal a function's parameters bring: `signal`, `{ signal }`, or `ctx.signal`. */
function parameterSignal(ctx: FileContext, fn: FunctionLike): Signal | undefined {
  const owner = functionName(fn);
  for (const parameter of fn.parameters) {
    const name = parameter.name;
    if (ts.isIdentifier(name)) {
      if (isSignalTyped(ctx, name)) return { text: name.text, owner };
      if (holdsSignal(ctx, name)) return { text: `${name.text}.signal`, owner };
    } else if (ts.isObjectBindingPattern(name)) {
      for (const element of name.elements) {
        const property = element.propertyName ?? element.name;
        if (
          ts.isIdentifier(property) &&
          property.text === "signal" &&
          ts.isIdentifier(element.name) &&
          isSignalTyped(ctx, element.name)
        ) {
          return { text: element.name.text, owner };
        }
      }
    }
  }
  return undefined;
}

/** Where a `const` is in scope: its block, or the loop it is the variable of (`for (const s of …)`). */
function blockOf(declaration: ts.VariableDeclaration): ts.Node {
  const list = declaration.parent;
  const holder = list.parent;
  if (ts.isForOfStatement(holder) || ts.isForInStatement(holder) || ts.isForStatement(holder)) {
    return holder;
  }
  return holder.parent;
}

/** The signal a call is in the scope of: the innermost local declared before it, or parameter. */
function signalFor(scopes: readonly Scope[], call: ts.Node): Signal | undefined {
  for (let index = scopes.length - 1; index >= 0; index -= 1) {
    const scope = scopes[index];
    if (scope === undefined) continue;
    const local = scope.locals.findLast(
      (one) => call.pos >= one.block.pos && call.end <= one.block.end,
    );
    if (local !== undefined) return local;
    if (scope.param !== undefined) return scope.param;
  }
  return undefined;
}

function signalProperty(literal: ts.ObjectLiteralExpression): boolean {
  return literal.properties.some(
    (property) =>
      (ts.isShorthandPropertyAssignment(property) || ts.isPropertyAssignment(property)) &&
      (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
      property.name.text === "signal",
  );
}

/** The types whose values are not known: a call that returns one may still be running. */
const OPEN = new Set(["any", "unknown"]);

/**
 * Whether what a call returns can still be running when the call returns, read from its type: a
 * promise or thenable, an async iterable, an event emitter (`on` and `emit`, as streams have), or
 * a value that holds a signal and passes it on (`new Request(…)`). A synchronous result (`string`,
 * `void`) cannot be stopped, so passing the signal to the call changes nothing.
 */
function mayStillRun(ctx: FileContext, call: Call): boolean {
  if (ctx.types.isPromiseLike(call) || OPEN.has(ctx.types.typeTextOf(call))) return true;
  const properties = ctx.types.propertyTypesOf(call) ?? [];
  const has = (name: string): boolean => properties.some((property) => property.name === name);
  return (
    // TypeScript names the `Symbol.asyncIterator` property `__@asyncIterator@<id>`.
    properties.some((property) => property.name.startsWith("__@asyncIterator@")) ||
    (has("on") && has("emit")) ||
    hasSignalProperty(ctx, call)
  );
}

/** A call that may take a signal: `fetch(…)`, or `new Request(…)`. */
type Call = ts.CallExpression | ts.NewExpression;

/**
 * The methods whose call on a value hands it to work that goes on after the statement: a promise's
 * `then`, `catch` and `finally`, an emitter's `on` and `once`, a stream's `pipe`.
 */
const LATER_METHODS: ReadonlySet<string> = new Set([
  "then",
  "catch",
  "finally",
  "on",
  "once",
  "pipe",
]);

/** How many `const` names and method results a use is followed through. */
const USE_LIMIT = 8;

/** The expression a value is used as, past parentheses, `as`, `satisfies` and `!`. */
function outermost(node: ts.Expression): ts.Expression {
  let at = node;
  while (
    ts.isParenthesizedExpression(at.parent) ||
    ts.isAsExpression(at.parent) ||
    ts.isSatisfiesExpression(at.parent) ||
    ts.isNonNullExpression(at.parent)
  ) {
    at = at.parent;
  }
  return at;
}

/** The references to a `const` or `let` declared with a plain name, in the function or file it is in. */
function referencesOf(ctx: FileContext, name: ts.Identifier): ts.Identifier[] {
  const symbol = ctx.types.symbolAt(name);
  if (symbol === undefined) return [];
  let scope: ts.Node = name.parent;
  while (!ts.isSourceFile(scope) && !isFunctionLike(scope)) scope = scope.parent;
  const found: ts.Identifier[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node !== name && node.text === name.text) {
      if (ctx.types.symbolAt(node)?.id === symbol.id) found.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(scope);
  return found;
}

/**
 * Whether a value that may still be running is used asynchronously: awaited, given a `then`, a
 * listener or a `pipe`, piped into, iterated with `for await`, returned, passed as an argument,
 * stored, or left to run unread. A value used only by synchronous method calls (whose results
 * cannot still be running) has finished its work by the end of them: a signal would stop nothing.
 * Decided from how the value is used, never from the callee's name.
 */
function usedAsynchronously(
  ctx: FileContext,
  value: ts.Expression,
  depth = 0,
  /** Whether `value` is what a method of the call's result returned (`hash.update(body)`). */
  chained = false,
): boolean {
  if (depth > USE_LIMIT) return true;
  const node = outermost(value);
  const parent = node.parent;
  // A chained result left unread is the same work as before it, unless it is a promise of its own.
  if (chained && ts.isExpressionStatement(parent)) return ctx.types.isPromiseLike(node);
  if (ts.isPropertyAccessExpression(parent) && parent.expression === node) {
    const call = parent.parent;
    // A property read, not called: the value itself goes nowhere.
    if (!ts.isCallExpression(call) || call.expression !== parent) return false;
    if (LATER_METHODS.has(parent.name.text)) return true;
    return mayStillRun(ctx, call) && usedAsynchronously(ctx, call, depth + 1, true);
  }
  if (ts.isVariableDeclaration(parent) && parent.initializer === node) {
    if (!ts.isIdentifier(parent.name)) return true;
    const references = referencesOf(ctx, parent.name);
    return references.some((reference) => usedAsynchronously(ctx, reference, depth + 1));
  }
  // `for (const x of value)` reads it synchronously; `for await` waits on it.
  if (ts.isForOfStatement(parent) && parent.expression === node) {
    return parent.awaitModifier !== undefined;
  }
  // Awaited, returned, passed, stored, left unread: the work goes on past this statement.
  return true;
}

/** A `new Request(…)` passed in: it is checked where it is built. */
function isBuiltRequest(ctx: FileContext, node: ts.Expression): boolean {
  const bare = withoutParentheses(node);
  return ts.isNewExpression(bare) && ctx.types.platformTypeOf(bare) === "Request";
}

/** What an options value gives: a signal, none, or one its type cannot tell. */
function optionsGive(ctx: FileContext, options: ts.Expression): Given {
  if (ctx.types.hasDefinedProperty(options, "signal")) return { kind: "passed" };
  if (hasSignalProperty(ctx, options)) {
    return { kind: "unreadable", carrier: options, reason: OPTIONAL };
  }
  return { kind: "none", options };
}

function given(ctx: FileContext, call: Call, at: SignalParameter, signal: Signal): Given {
  const args = call.arguments ?? [];
  const spread = args.find(ts.isSpreadElement);
  if (spread !== undefined) {
    return {
      kind: "unreadable",
      carrier: spread,
      reason: "the arguments are spread",
    };
  }
  // A `Request` before the options carries its own signal.
  const carrier = args.slice(0, at.index).find((argument) => hasSignalProperty(ctx, argument));
  if (carrier !== undefined && isBuiltRequest(ctx, carrier)) return { kind: "passed" };
  // `fetch(request)` where the signal in scope is `request.signal`.
  if (carrier !== undefined && `${oneLine(carrier)}.signal` === signal.text)
    return { kind: "passed" };
  const argument = args[at.index];
  const value = argument === undefined ? undefined : withoutParentheses(argument);
  if (value === undefined || (ts.isIdentifier(value) && value.text === "undefined")) {
    return carrier === undefined
      ? { kind: "none", options: undefined }
      : { kind: "unreadable", carrier, reason: carrierReason(ctx, carrier) };
  }
  if (at.property === undefined) return { kind: "passed" };
  // `fetch(url, options)` where the signal in scope is `options.signal`.
  if (`${oneLine(value)}.signal` === signal.text) return { kind: "passed" };
  if (!ts.isObjectLiteralExpression(value)) return optionsGive(ctx, value);
  if (signalProperty(value)) return { kind: "passed" };
  for (const property of value.properties) {
    if (!ts.isSpreadAssignment(property)) continue;
    const from = optionsGive(ctx, property.expression);
    if (from.kind !== "none") return from;
  }
  return { kind: "none", options: value };
}

/** The call's arguments once the signal is passed, each as `text` reads a node. */
function argumentsWithSignal(
  call: Call,
  at: SignalParameter,
  signal: Signal,
  options: ts.Expression | undefined,
  text: (node: ts.Node) => string,
): string[] {
  const written = (call.arguments ?? []).map(text);
  while (written.length < at.index) written.push("undefined");
  const entry = signal.text === "signal" ? "signal" : `signal: ${signal.text}`;
  let value: string;
  if (at.property === undefined) {
    value = signal.text;
  } else if (options === undefined) {
    value = `{ ${entry} }`;
  } else {
    const bare = withoutParentheses(options);
    value = ts.isObjectLiteralExpression(bare)
      ? `{ ${[...bare.properties.map(text), entry].join(", ")} }`
      : `{ ...${text(bare)}, ${entry} }`;
  }
  written[at.index] = value;
  return written;
}

/** How the call is written up to its parentheses: `fetch`, `this.client.get<T>`, `new Request`. */
function calleeText(call: Call): string {
  const typeArguments =
    call.typeArguments === undefined ? "" : `<${call.typeArguments.map(oneLine).join(", ")}>`;
  if (ts.isNewExpression(call)) return `new ${oneLine(call.expression)}${typeArguments}`;
  return `${oneLine(call.expression)}${call.questionDotToken === undefined ? "" : "?."}${typeArguments}`;
}

function checkCall(ctx: FileContext, call: Call, signal: Signal): void {
  const at = ctx.types.signalParameterOf(call);
  if (at === undefined) return;
  // `signal.addEventListener("abort", …)` is the signal's own listener.
  const callee = withoutParentheses(call.expression);
  if (ts.isPropertyAccessExpression(callee)) {
    const receiver = ctx.types.platformTypeOf(callee.expression);
    if (receiver === SIGNAL_TYPE || receiver === "AbortController") return;
  }
  if (!mayStillRun(ctx, call) || !usedAsynchronously(ctx, call)) return;
  const found = given(ctx, call, at, signal);
  if (found.kind === "passed") return;
  const name = calleeText(call);
  const written = call.arguments?.[at.index];
  const options =
    found.kind === "none"
      ? found.options
      : written === undefined || ts.isSpreadElement(written)
        ? undefined
        : written;
  const hintCall = `${name}(${argumentsWithSignal(call, at, signal, options, oneLine).join(", ")})`;
  if (found.kind === "unreadable") {
    ctx.unknown({
      message: `not checked: whether \`${oneLine(found.carrier)}\` carries a signal: ${found.reason}`,
      hint: `pass it in the call: \`${hintCall}\``,
      node: found.carrier,
    });
    return;
  }
  const cancelled = signal.owner === undefined ? "the enclosing function" : `\`${signal.owner}\``;
  const args = call.arguments;
  // `new Request` written without parentheses has no argument list to edit.
  const fixes =
    args === undefined
      ? []
      : [
          {
            title: `pass \`${signal.text}\` to \`${name}\``,
            edits: [
              {
                location: { file: ctx.file, start: args.pos, end: args.end },
                newText: argumentsWithSignal(call, at, signal, options, (node) =>
                  node.getText(),
                ).join(", "),
              },
            ],
          },
        ];
  ctx.report({
    message: `\`${name}(…)\` accepts an \`AbortSignal\`, but \`${signal.text}\` is not passed, so cancelling ${cancelled} does not stop it`,
    hint: `pass it: \`${hintCall}\`${fixes.length > 0 ? " (quick fix)" : ""}`,
    node: call,
    fixes,
  });
}

/** Off by default since 1.3: 2 of 10 of its findings checked on real projects were right. */
const OFF_BY_DEFAULT: OffByDefault = { since: "1.3", right: 2, checked: 10 };

const EXPLAIN = `# node/abort-signal-not-passed

The signal in scope is a parameter typed \`AbortSignal\`, a \`signal\` property of a parameter (\`ctx.signal\`, \`{ signal }\`, \`opts.signal\` of \`opts: { signal?: AbortSignal }\`), or a local \`const\` (\`const signal = controller.signal\`) in the block or loop it is declared in. The optional \`signal\` of a platform options type (\`init: RequestInit\`) is options passed through, not the function's signal.

\`\`\`ts example-bad
export async function loadOrder(id: string, signal: AbortSignal): Promise<Response> {
  return fetch(\`/orders/\${id}\`);
}
\`\`\`

Pass the signal on, in the place the callee takes it:

\`\`\`ts example-good
export async function loadOrder(id: string, signal: AbortSignal): Promise<Response> {
  return fetch(\`/orders/\${id}\`, { signal });
}
\`\`\`

The quick fix writes the signal into the call: as the argument the callee takes it in, or as \`signal\` in its options object.

## Why it matters

When a client disconnects or a deadline passes, the code that holds the signal aborts it. A call that was not given the signal keeps running: a request keeps a connection and the server on the other side busy, a timer still fires, a query still runs. Under load the abandoned work adds up.

The rule decides from the callee's signature alone: a parameter whose type is a signal (an object type with \`aborted: boolean\`, such as \`AbortSignal\`), or an options parameter with a writable \`signal\` property of that type. That covers \`fetch\`, \`new Request\`, \`setTimeout\` from \`node:timers/promises\`, \`events.once\`, and the project's and packages' own functions. A call is reported only when what it returns can still be running after the call returns: a promise, an async iterable, an event emitter such as a stream, or a value that holds the signal (\`new Request\`). A call that returns a plain value has finished, and a signal would stop nothing. The same holds for a result used only through synchronous method calls, in the same chain or in later statements (\`createHash("sha256").update(body).digest("hex")\`): the call is reported only when its result is awaited, given \`then\`, \`on\`, \`once\` or \`pipe\`, piped into, iterated with \`for await\`, returned, passed as an argument, stored, or left unread.

## When it says “not checked”

- the options are a value whose type has an optional \`signal\` (\`init: RequestInit\`): pass the signal in the call (\`{ ...init, signal }\`), or type the options with a required \`signal\`;
- an argument before the options carries its own signal (a \`Request\` from elsewhere; a \`new Request(…)\` written in the call is checked where it is built);
- the arguments are spread (\`f(...args)\`).

## What it does not catch

- a function that has no signal but is called by one that has;
- a signal that is passed but is not the one in scope (another controller's);
- a call that returns nothing but keeps work registered (\`target.addEventListener(…)\`).

## Turn it on or off

${offByDefaultText(OFF_BY_DEFAULT)}

\`\`\`ts
addons: ["node/abort-signal-not-passed"]
rules: { "node/abort-signal-not-passed": "error" } // on, as an error
\`\`\`
`;

export const abortSignalNotPassed = defineRule({
  kind: "file",
  meta: {
    description:
      "A function that has an `AbortSignal` calls a function that accepts one without passing it: cancelling the function does not stop that call.",
    summary: "a call that accepts an `AbortSignal` and is not given the one in scope",
    defaultSeverity: "warning",
    tier: "addon",
    addon: "abort-signal-not-passed",
    offByDefault: OFF_BY_DEFAULT,
    group: "cancellation",
    explain: EXPLAIN,
  },
  check(ctx) {
    const scopes: Scope[] = [];
    const visit = (node: ts.Node): void => {
      if (isFunctionLike(node)) {
        scopes.push({ param: parameterSignal(ctx, node), locals: [] });
        ts.forEachChild(node, visit);
        scopes.pop();
        return;
      }
      const scope = scopes.at(-1);
      if (
        scope !== undefined &&
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        isConst(node) &&
        isSignalTyped(ctx, node.name)
      ) {
        let owner: FunctionLike | undefined;
        for (let at: ts.Node = node.parent; !ts.isSourceFile(at); at = at.parent) {
          if (isFunctionLike(at)) {
            owner = at;
            break;
          }
        }
        scope.locals.push({
          text: node.name.text,
          owner: owner === undefined ? undefined : functionName(owner),
          block: blockOf(node),
        });
      }
      ts.forEachChild(node, visit);
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        const signal = signalFor(scopes, node);
        if (signal !== undefined) checkCall(ctx, node, signal);
      }
    };
    visit(ctx.sourceFile);
  },
});
