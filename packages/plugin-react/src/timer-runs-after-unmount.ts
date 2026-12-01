import ts from "@stateward/core/typescript";
import { defineRule } from "@stateward/core";
import type { Fix, FileContext, TextEdit, TypeQueries } from "@stateward/core";
import {
  cleanupsOf,
  declarationNode,
  effectsIn,
  enclosingFunction,
  propOf,
  setterCall,
  textOf,
  within,
  type Effect,
} from "./effects.js";
import {
  globalCallName,
  isReactCall,
  packageGlobalCall,
  packageGlobalUnknown,
  unwrapped,
} from "./react.js";
import { fitted, waysHint } from "./text.js";

const EXPLAIN = `# react/timer-runs-after-unmount

A timer kept in a ref and not cleared on unmount still runs after the component is gone, and can navigate or call out from a page the user left.

\`\`\`tsx example-bad
import { useRef } from "react";

export function RailMenu({ onClose }: { onClose: () => void }) {
  const closeTimer = useRef<number | undefined>(undefined);
  const choose = () => {
    closeTimer.current = window.setTimeout(() => onClose(), 150);
  };
  return <button onClick={choose}>Done</button>;
}
\`\`\`

Clear the timer in an effect cleanup that runs on unmount:

\`\`\`tsx example-good
import { useEffect, useRef } from "react";

export function RailMenu({ onClose }: { onClose: () => void }) {
  const closeTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  const choose = () => {
    closeTimer.current = window.setTimeout(() => onClose(), 150);
  };
  return <button onClick={choose}>Done</button>;
}
\`\`\`

The quick fix writes that effect after the ref's declaration (and imports \`useEffect\` when the file does not); it is tried on a copy of your code before it is offered.

A \`cancelAnimationFrame\` needs a number, and a clear call needs more than \`null\`: when the ref's type can be \`undefined\` (for a frame) or \`null\`, the effect puts an \`if\` around the clear call so that it compiles. A timer that is meant to run after the component is gone is stated with \`// stateward-ignore react/timer-runs-after-unmount: <why>\` on the line above it.

## Why it matters

\`setTimeout\`, \`setInterval\` and \`requestAnimationFrame\` keep running after the component is gone. When the callback only sets the component's own state, that is harmless: React ignores a state update after unmount, so this rule stays silent. It speaks when the callback still has an effect: a menu that calls \`navigate(…)\` after a delay moves the user somewhere they did not ask to go; a prop callback, a store dispatch, a request or an analytics event fires for a screen that is closed. Such timers are usually started in an event handler, where \`react/effect-missing-cleanup\` cannot see them.

## When it says “not checked”

A cleanup that hands the ref to a function stateward cannot see into (\`return () => stopAll(closeTimer)\`), or an effect that returns a function declared outside it, is listed as not checked. Clear the ref in the cleanup itself.

A \`setInterval\` or \`setTimeout\` that a package's types declare as a global is not the platform's until the config's \`platform\` lists the package; until then the place is listed as not checked, with the line to add.

## What it does not catch

It reports a \`useRef\` that the component assigns \`setTimeout(…)\`, \`setInterval(…)\` or \`requestAnimationFrame(…)\` (also as \`window.setTimeout\`), anywhere in the component, when no effect cleanup clears that ref and the timer's callback (or a function of the component it calls) calls a prop or a value from \`useContext\`; calls the platform's \`fetch\`, \`navigator.sendBeacon\`, \`window.open\` or a \`document\` method; or writes to storage, \`document\` or another ref. The platform's functions are read from their declarations, not their names. The message names the action. A cleanup clears it when it calls \`clearTimeout(ref.current)\`, \`clearInterval(ref.current)\` or \`cancelAnimationFrame(ref.current)\`, directly, through a copy of the id, or through a helper declared in the component. It is silent on:

- a timer whose callback only sets the component's own state;
- a timer whose id is kept in a variable, an object or a list, not in a \`useRef\`;
- a timer started in a function outside the component;
- a call of a package function (a router's \`navigate\`, a store's \`dispatch\`, an analytics call): a name does not say what it does. Pass it in as a prop or read it from context, and the call is checked;
- a timer an effect starts that \`react/effect-missing-cleanup\` already reports: one cause, one message.

## Turn it on or off

\`\`\`ts
rules: { "react/timer-runs-after-unmount": "off" } // or "error"
\`\`\`
`;

type Kind = "timeout" | "interval" | "frame";

const KIND_OF: ReadonlyMap<string, Kind> = new Map([
  ["setTimeout", "timeout"],
  ["setInterval", "interval"],
  ["requestAnimationFrame", "frame"],
]);

const KINDS: readonly Kind[] = ["timeout", "interval", "frame"];

const CLEAR_OF: Readonly<Record<Kind, string>> = {
  timeout: "clearTimeout",
  interval: "clearInterval",
  frame: "cancelAnimationFrame",
};

/** Whether the ref's value can be `undefined` or `null`, from how `useRef` is written. */
type Empty = { readonly undef: boolean; readonly nul: boolean };

function emptyOf(call: ts.CallExpression, sourceFile: ts.SourceFile): Empty {
  const [typeArgument] = call.typeArguments ?? [];
  if (typeArgument !== undefined) {
    const text = typeArgument.getText(sourceFile);
    return { undef: /\bundefined\b/.test(text), nul: /\bnull\b/.test(text) };
  }
  const [initial] = call.arguments;
  if (initial === undefined) return { undef: true, nul: false };
  const value = unwrapped(initial);
  return {
    undef: ts.isIdentifier(value) && value.text === "undefined",
    nul: value.kind === ts.SyntaxKind.NullKeyword,
  };
}

/** The statement that clears the timer: guarded where the clear call does not take the ref's empty value. */
function clearStatement(kind: Kind, name: string, empty: Empty): string {
  const current = `${name}.current`;
  const clear = `${CLEAR_OF[kind]}(${current});`;
  // `cancelAnimationFrame` takes only a number; `clearTimeout` and `clearInterval` take `undefined`.
  if (empty.nul) {
    return `if (${current} !== null${empty.undef ? ` && ${current} !== undefined` : ""}) ${clear}`;
  }
  return kind === "frame" && empty.undef ? `if (${current} !== undefined) ${clear}` : clear;
}

/** The effect that clears each timer on unmount, as lines of code. */
function effectLines(
  hook: string,
  name: string,
  kinds: readonly Kind[],
  empty: Empty,
): readonly string[] {
  const statements = kinds.map((kind) => clearStatement(kind, name, empty));
  const [only] = statements;
  if (only !== undefined && statements.length === 1 && only.startsWith("clear")) {
    return [`${hook}(() => () => ${only.slice(0, -1)}, []);`];
  }
  return [`${hook}(() => () => {`, ...statements.map((one) => `  ${one}`), "}, []);"];
}

/** The reading for a timer that is meant to run after the component is gone. */
function onPurposeWay(): { text: string } {
  return {
    text: "if it should still run after the component is gone, say so on the line above the timer with `// stateward-ignore react/timer-runs-after-unmount: <why>`",
  };
}

/** `ref.current = setTimeout(…)`: where a timer is stored in a ref. */
type Assignment = { call: ts.CallExpression; kind: Kind; inEffect: boolean };

function componentName(owner: ts.SignatureDeclaration): string | undefined {
  if ((ts.isFunctionDeclaration(owner) || ts.isFunctionExpression(owner)) && owner.name) {
    return owner.name.text;
  }
  let current: ts.Node = owner.parent;
  // `const HoverChip = memo(() => …)`
  while (ts.isCallExpression(current) || ts.isParenthesizedExpression(current)) {
    current = current.parent;
  }
  return ts.isVariableDeclaration(current) && ts.isIdentifier(current.name)
    ? current.name.text
    : undefined;
}

/** The function a name stands for when it is written in the component: `const close = () => …`. */
function functionOf(
  types: TypeQueries,
  expression: ts.Expression,
  owner: ts.SignatureDeclaration,
): ts.SignatureDeclaration | undefined {
  const value = unwrapped(expression);
  if (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) return value;
  if (!ts.isIdentifier(value)) return undefined;
  const declaration = declarationNode(types, value);
  if (declaration === undefined || !within(declaration, owner)) return undefined;
  if (ts.isFunctionDeclaration(declaration)) return declaration;
  if (ts.isVariableDeclaration(declaration) && declaration.initializer !== undefined) {
    const initial = unwrapped(declaration.initializer);
    if (ts.isArrowFunction(initial) || ts.isFunctionExpression(initial)) return initial;
  }
  return undefined;
}

/** The platform's storage methods that write (`Storage`, read from the declaration). */
const STORAGE_WRITES: ReadonlySet<string> = new Set(["setItem", "removeItem", "clear"]);

/** The platform's globals whose writes outlive a component. */
const LASTING_GLOBALS: ReadonlySet<string> = new Set([
  "document",
  "localStorage",
  "sessionStorage",
]);

/** The name at the root of `a.b.c`: `a`. */
function rootOf(expression: ts.Expression): ts.Expression {
  let current = unwrapped(expression);
  while (ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current)) {
    current = unwrapped(current.expression);
  }
  return current;
}

/** Whether a name is a value read from `useContext(…)`, directly or destructured. */
function fromContext(types: TypeQueries, identifier: ts.Expression): boolean {
  if (!ts.isIdentifier(identifier)) return false;
  let declaration = declarationNode(types, identifier);
  while (declaration !== undefined && ts.isBindingElement(declaration)) {
    declaration = declaration.parent.parent;
  }
  return (
    declaration !== undefined &&
    ts.isVariableDeclaration(declaration) &&
    declaration.initializer !== undefined &&
    isReactCall(types, declaration.initializer, "useContext")
  );
}

/**
 * The call that still has an effect once the component is gone, as written: a prop or context
 * callback, or the platform's `fetch`, `navigator.sendBeacon`, a storage write, a `document` call or
 * `window.open`, each read from its declaration. Undefined for anything else: a package's function
 * says what it does only through its contract.
 */
function lastingCall(
  types: TypeQueries,
  callee: ts.Expression,
  owner: ts.SignatureDeclaration,
  sourceFile: ts.SourceFile,
): string | undefined {
  const target = unwrapped(callee);
  const shown = `${textOf(target, sourceFile)}(…)`;
  if (propOf(types, target, owner) !== undefined) return shown;
  const root = rootOf(target);
  if (fromContext(types, root)) return shown;
  if (ts.isIdentifier(target)) {
    return target.text === "fetch" && types.isPlatformName(target) ? shown : undefined;
  }
  if (!ts.isPropertyAccessExpression(target) || !ts.isIdentifier(root)) return undefined;
  if (!types.isPlatformName(root) || !types.isPlatformName(target.name)) return undefined;
  const method = target.name.text;
  const base = root.text;
  if ((base === "localStorage" || base === "sessionStorage") && STORAGE_WRITES.has(method)) {
    return shown;
  }
  if (base === "navigator" && method === "sendBeacon") return shown;
  if (base === "document" || (base === "window" && method === "open")) return shown;
  return undefined;
}

/**
 * What a timer's callback does that outlives the component, one helper declared in the component
 * deep: the call as written, or a write to another ref, `document` or storage. Setting this
 * component's own state does not count: React ignores it after unmount.
 */
function lastingEffectOf(
  types: TypeQueries,
  fn: ts.SignatureDeclaration,
  owner: ts.SignatureDeclaration,
  timerRef: ts.VariableDeclaration,
  sourceFile: ts.SourceFile,
  depth: number,
): string | undefined {
  let found: string | undefined;
  const visit = (node: ts.Node): void => {
    if (found !== undefined) return;
    if (ts.isCallExpression(node) && setterCall(types, node) === undefined) {
      found = lastingCall(types, node.expression, owner, sourceFile);
      if (found !== undefined) return;
      const helper = depth < 1 ? functionOf(types, node.expression, owner) : undefined;
      if (helper !== undefined && helper !== fn) {
        found = lastingEffectOf(types, helper, owner, timerRef, sourceFile, depth + 1);
        if (found !== undefined) return;
      }
    }
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      (ts.isPropertyAccessExpression(node.left) || ts.isElementAccessExpression(node.left))
    ) {
      const root = rootOf(node.left);
      const declaration = ts.isIdentifier(root) ? declarationNode(types, root) : undefined;
      const isRefWrite =
        declaration !== undefined &&
        declaration !== timerRef &&
        ts.isVariableDeclaration(declaration) &&
        declaration.initializer !== undefined &&
        isReactCall(types, declaration.initializer, "useRef");
      const isGlobalWrite =
        ts.isIdentifier(root) && LASTING_GLOBALS.has(root.text) && types.isPlatformName(root);
      if (isRefWrite || isGlobalWrite) {
        found = `${textOf(node.left, sourceFile)} = …`;
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  if ("body" in fn && fn.body !== undefined) visit(fn.body);
  return found;
}

/** Whether `expression` reads `ref.current`, or a variable that was set to it. */
function readsCurrent(
  types: TypeQueries,
  expression: ts.Expression,
  ref: ts.VariableDeclaration,
): boolean {
  const value = unwrapped(expression);
  if (ts.isPropertyAccessExpression(value) || ts.isIdentifier(value)) {
    if (ts.isPropertyAccessExpression(value)) {
      return (
        value.name.text === "current" &&
        ts.isIdentifier(value.expression) &&
        declarationNode(types, value.expression) === ref
      );
    }
    const declaration = declarationNode(types, value);
    return (
      declaration !== undefined &&
      ts.isVariableDeclaration(declaration) &&
      declaration.initializer !== undefined &&
      ts.isPropertyAccessExpression(unwrapped(declaration.initializer)) &&
      readsCurrent(types, declaration.initializer, ref)
    );
  }
  return false;
}

/** Whether `expression` is the ref itself: `closeTimer`. */
function isRef(
  types: TypeQueries,
  expression: ts.Expression,
  ref: ts.VariableDeclaration,
): boolean {
  const value = unwrapped(expression);
  return ts.isIdentifier(value) && declarationNode(types, value) === ref;
}

/** What the unmount cleanups of a component do with a ref. */
type Unmount = {
  cleared: Set<Kind>;
  /** The function the cleanup hands the ref to, as written; undefined when it hands it to none. */
  handedTo: string | undefined;
  unreadable: boolean;
  /** The effect hook as written (`useEffect`, `React.useEffect`) in the first effect that cannot be read. */
  hook: string | undefined;
};

/** The calls a cleanup makes, following helpers declared in the component two levels deep. */
function callsOf(
  types: TypeQueries,
  fn: ts.SignatureDeclaration,
  owner: ts.SignatureDeclaration,
  seen: Set<ts.Node>,
  depth: number,
): ts.CallExpression[] {
  if (seen.has(fn)) return [];
  seen.add(fn);
  const calls: ts.CallExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      calls.push(node);
      const helper = depth < 2 ? functionOf(types, node.expression, owner) : undefined;
      if (helper !== undefined) calls.push(...callsOf(types, helper, owner, seen, depth + 1));
    }
    ts.forEachChild(node, visit);
  };
  if ("body" in fn && fn.body !== undefined) visit(fn.body);
  return calls;
}

function unmountOf(
  sourceFile: ts.SourceFile,
  types: TypeQueries,
  ref: ts.VariableDeclaration,
  effects: readonly Effect[],
  owner: ts.SignatureDeclaration,
): Unmount {
  const result: Unmount = {
    cleared: new Set(),
    handedTo: undefined,
    unreadable: false,
    hook: undefined,
  };
  for (const effect of effects) {
    const cleanups = cleanupsOf(types, effect);
    if (cleanups.unreadable) {
      result.unreadable = true;
      result.hook ??= textOf(effect.call.expression, sourceFile);
    }
    const seen = new Set<ts.Node>();
    const calls = [
      ...cleanups.functions.flatMap((fn) => callsOf(types, fn, owner, seen, 0)),
      ...cleanups.returnedCalls,
    ];
    for (const call of calls) {
      const name = globalCallName(types, call);
      const first = call.arguments[0];
      const clears = KINDS.find((kind) => CLEAR_OF[kind] === name);
      if (clears !== undefined && first !== undefined && readsCurrent(types, first, ref)) {
        result.cleared.add(clears);
        continue;
      }
      const callee = unwrapped(call.expression);
      const isOwnHelper = functionOf(types, callee, owner) !== undefined;
      if (
        !isOwnHelper &&
        call.arguments.some(
          (argument) => isRef(types, argument, ref) || readsCurrent(types, argument, ref),
        )
      ) {
        result.handedTo ??= textOf(callee, sourceFile);
        result.hook ??= textOf(effect.call.expression, sourceFile);
      }
    }
  }
  return result;
}

/**
 * Every `ref.current = setTimeout(…)` outside the effects whose timer another package declares,
 * with that timer's name and packages.
 */
function packageTimersOf(
  types: TypeQueries,
  ref: ts.VariableDeclaration,
  effects: readonly Effect[],
  ownPackage: string | undefined,
): { call: ts.CallExpression; timer: { name: string; packages: readonly string[] } }[] {
  const owner = enclosingFunction(ref);
  if (owner === undefined) return [];
  const names: ReadonlySet<string> = new Set(KIND_OF.keys());
  const found: { call: ts.CallExpression; timer: { name: string; packages: readonly string[] } }[] =
    [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left) &&
      node.left.name.text === "current" &&
      isRef(types, node.left.expression, ref)
    ) {
      const right = unwrapped(node.right);
      const own = enclosingFunction(node);
      const timer = ts.isCallExpression(right)
        ? packageGlobalCall(types, right, names, ownPackage)
        : undefined;
      if (
        ts.isCallExpression(right) &&
        timer !== undefined &&
        !effects.some((effect) => effect.callback === own)
      ) {
        found.push({ call: right, timer });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(owner);
  return found;
}

/** Every `ref.current = setTimeout(…)` in the component, handlers and effects alike. */
function assignmentsOf(
  types: TypeQueries,
  ref: ts.VariableDeclaration,
  owner: ts.SignatureDeclaration,
  effects: readonly Effect[],
): Assignment[] {
  const found: Assignment[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left) &&
      node.left.name.text === "current" &&
      isRef(types, node.left.expression, ref)
    ) {
      const right = unwrapped(node.right);
      const name = ts.isCallExpression(right) ? globalCallName(types, right) : undefined;
      const kind = name === undefined ? undefined : KIND_OF.get(name);
      if (ts.isCallExpression(right) && kind !== undefined) {
        const own = enclosingFunction(node);
        found.push({
          call: right,
          kind,
          inEffect: effects.some((effect) => effect.callback === own),
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  if ("body" in owner && owner.body !== undefined) visit(owner.body);
  return found;
}

/** The imports and the effect that clear the ref on unmount, as one fix. */
function clearFix(
  ctx: FileContext,
  ref: ts.VariableDeclaration,
  name: string,
  missing: readonly Kind[],
): { fix: Fix; lines: readonly string[] } | undefined {
  const { sourceFile, types } = ctx;
  const statement = ref.parent.parent;
  if (!ts.isVariableStatement(statement) || !ts.isIdentifier(ref.name)) return undefined;
  const refCall = ref.initializer === undefined ? undefined : unwrapped(ref.initializer);
  if (refCall === undefined || !ts.isCallExpression(refCall)) return undefined;
  if (!isReactCall(types, refCall, "useRef")) return undefined;
  const callee = unwrapped(refCall.expression);
  const edits: TextEdit[] = [];
  let hook = "useEffect";
  if (ts.isPropertyAccessExpression(callee)) {
    hook = `${textOf(callee.expression, sourceFile)}.useEffect`;
  } else {
    const imports = sourceFile.statements.filter(
      (each): each is ts.ImportDeclaration =>
        ts.isImportDeclaration(each) &&
        ts.isStringLiteral(each.moduleSpecifier) &&
        each.moduleSpecifier.text === "react" &&
        each.importClause?.phaseModifier !== ts.SyntaxKind.TypeKeyword,
    );
    const named = imports.flatMap((each) => {
      const bindings = each.importClause?.namedBindings;
      return bindings !== undefined && ts.isNamedImports(bindings) ? [bindings] : [];
    });
    const existing = named
      .flatMap((bindings) => [...bindings.elements])
      .find((element) => (element.propertyName ?? element.name).text === "useEffect");
    if (existing !== undefined) {
      hook = existing.name.text;
    } else {
      const last = named
        .flatMap((bindings) => (bindings.elements.length > 0 ? [bindings] : []))
        .at(0);
      const lastElement = last?.elements.at(-1);
      if (lastElement !== undefined) {
        edits.push({
          location: { file: ctx.file, start: lastElement.end, end: lastElement.end },
          newText: ", useEffect",
        });
      } else {
        const lastImport = sourceFile.statements.filter(ts.isImportDeclaration).at(-1);
        if (lastImport === undefined) return undefined;
        edits.push({
          location: { file: ctx.file, start: lastImport.end, end: lastImport.end },
          newText: `\nimport { useEffect } from "react";`,
        });
      }
    }
  }
  const indent = " ".repeat(
    sourceFile.getLineAndCharacterOfPosition(statement.getStart(sourceFile)).character,
  );
  const lines = effectLines(hook, name, missing, emptyOf(refCall, sourceFile));
  edits.push({
    location: { file: ctx.file, start: statement.end, end: statement.end },
    newText: `\n${indent}${lines.join(`\n${indent}`)}`,
  });
  return { fix: { title: `Clear ${name} when the component unmounts`, edits }, lines };
}

function checkRef(ctx: FileContext, ref: ts.VariableDeclaration, effects: readonly Effect[]): void {
  const { types } = ctx;
  if (!ts.isIdentifier(ref.name)) return;
  const owner = enclosingFunction(ref);
  if (owner === undefined) return;
  const mine = effects.filter((effect) => effect.owner === owner);
  const assigned = assignmentsOf(types, ref, owner, mine);
  // A timer another package declares may not be the platform's. In an effect, the effect rule
  // already names that call as not checked.
  const ownPackage = types.packageOf(ctx.file);
  const unread = packageTimersOf(types, ref, mine, ownPackage).at(0);
  if (unread !== undefined) {
    ctx.unknown({
      ...packageGlobalUnknown(unread.timer, `whether \`${ref.name.text}\` is cleared on unmount`),
      node: unread.call,
    });
  }
  if (assigned.length === 0) return;
  const unmount = unmountOf(ctx.sourceFile, types, ref, mine, owner);
  const kinds = [...new Set(assigned.map((each) => each.kind))];
  const missing = kinds.filter((kind) => !unmount.cleared.has(kind));
  if (missing.length === 0) return;
  // Only a callback that does something lasting is a bug: React ignores setState after unmount.
  const lasting = assigned.flatMap((each) => {
    if (!missing.includes(each.kind)) return [];
    const callback = each.call.arguments[0];
    if (callback === undefined) return [];
    const target = functionOf(types, callback, owner);
    const action =
      target === undefined
        ? lastingCall(types, callback, owner, ctx.sourceFile)
        : lastingEffectOf(types, target, owner, ref, ctx.sourceFile, 0);
    return action === undefined ? [] : [{ ...each, action }];
  });
  // The effect rule reports the timers an effect starts; this finding sits on that same call, so
  // that rule's message wins (`yieldsTo`).
  const first = lasting.find((each) => each.inEffect && each.kind !== "frame") ?? lasting.at(0);
  if (first === undefined) return;
  const name = ref.name.text;
  const refCall = ref.initializer === undefined ? undefined : unwrapped(ref.initializer);
  const empty =
    refCall !== undefined && ts.isCallExpression(refCall)
      ? emptyOf(refCall, ctx.sourceFile)
      : { undef: false, nul: false };
  if (unmount.handedTo !== undefined || unmount.unreadable) {
    const handedTo = unmount.handedTo;
    ctx.unknown({
      message: fitted(
        (cut) =>
          `not checked: whether \`${cut.name(name)}\` is cleared on unmount: ${
            unmount.unreadable || handedTo === undefined
              ? "its cleanup is not written in the effect"
              : `its cleanup hands it to \`${cut.name(handedTo)}\``
          }`,
      ),
      hint: waysHint([
        {
          text: "clear it in a cleanup written in an effect itself, so it can be checked",
          example: effectLines(unmount.hook ?? "useEffect", name, missing, empty),
        },
        onPurposeWay(),
      ]),
      node: first.call,
    });
    return;
  }
  const component = componentName(owner);
  const fix = clearFix(ctx, ref, name, missing);
  const writes = first.action.endsWith(" = …");
  const shownAction = writes ? first.action.slice(0, -4) : first.action;
  const who =
    component === undefined
      ? "the component"
      : /^use[A-Z]/.test(component)
        ? `the component that calls \`${component}\``
        : `\`${component}\``;
  ctx.report({
    message: fitted(
      (cut) =>
        `\`${cut.name(name)}\` can still ${writes ? "write" : "run"} \`${cut.name(shownAction)}\` after ${
          component === undefined || /^use[A-Z]/.test(component)
            ? who
            : `\`${cut.name(component)}\``
        } unmounts`,
    ),
    hint: waysHint([
      fix === undefined
        ? {
            text: "clear it in an effect cleanup that runs on unmount",
            example: effectLines("useEffect", name, missing, empty),
          }
        : {
            text: "add an effect that clears it on unmount, after the ref's declaration (quick fix)",
            example: fix.lines,
          },
      onPurposeWay(),
    ]),
    node: first.call,
    about: first.call,
    ...(fix === undefined ? {} : { fixes: [fix.fix] }),
  });
}

export const timerRunsAfterUnmount = defineRule({
  kind: "file",
  meta: {
    description:
      "A timer kept in a ref and not cleared on unmount still runs after the component is gone, and can navigate or call out from a page the user left.",
    summary: "a timer kept in a ref, never cleared on unmount, that navigates or calls out later",
    defaultSeverity: "warning",
    tier: "core",
    group: "effects",
    needsTypes: { library: "React", modules: ["react"] },
    yieldsTo: ["effect-missing-cleanup"],
    explain: EXPLAIN,
  },
  check(ctx) {
    const effects = effectsIn(ctx.types, ctx.sourceFile);
    const visit = (node: ts.Node): void => {
      if (
        ts.isVariableDeclaration(node) &&
        node.initializer !== undefined &&
        isReactCall(ctx.types, node.initializer, "useRef")
      ) {
        checkRef(ctx, node, effects);
      }
      ts.forEachChild(node, visit);
    };
    visit(ctx.sourceFile);
  },
});
