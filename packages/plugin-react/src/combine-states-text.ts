/*
 * The words of react/convention/combine-states-to-eliminate-invalid-state: its rule page, how
 * classes and writes read in a sentence, and its fixed hints. The rule file holds the logic.
 */
import type ts from "@stateward/core/typescript";
import type { UnknownCause, UnknownState } from "./state-model.js";

export const RULE_ID = "react/convention/combine-states-to-eliminate-invalid-state";

export const EXPLAIN = `# ${RULE_ID}

Two or more \`useState\` values of one component that the code only ever sets in some combinations: one state would hold exactly those combinations.

The rule reads every write to a component's \`useState\` values and builds the table of the combinations the writes reach. A finding states the combinations no write makes:

- one combination never reached: "\`showPanel\` is never true while \`member\` is \`undefined\`";
- several states, at most one of them set: "at most one of \`isNodeOpen\`, \`isAlignOpen\` and \`isColorOpen\` is set at a time";
- one state computed from another: "\`isDisabled\` always equals \`disabledText !== null\`". This one has a quick fix when the setter calls of the computed state are statements of their own;
- a write that leaves the combinations every other write keeps: "line 23 sets \`hasErrors\` to false and keeps \`message\`; every other write that sets \`hasErrors\` to false also sets \`message\` to \`null\`", at the setter call. The combination the write should restore must be one a write makes, or hold nothing yet (\`null\`, \`false\`, \`""\`, \`0\`, \`[]\`): a combination only the initial values hold with a value in it, such as a default colour, is a default, not a rule the code keeps. The last note names the read that shows the difference.

A value is written as code (\`true\`, \`null\`, \`"idle"\`); a kind of many values is written as the test that selects it (\`member !== undefined\`), or as "a non-empty string" when no single test does. The words are the same in the headline, the notes and the fix.

The notes are the table of the states the finding names: each combination of them the code reaches, with the code that reaches it (the initial values, or a handler, an effect or the render, with its line, and the states it keeps), then each combination never reached. With more than 6 reached combinations, the notes show the initial ones and the ones that hold a state while another is unset first. The fix shows one state that holds exactly the reached combinations, as a union with one case per line (up to 6), followed by how many combinations it keeps and how many setter calls and reads it changes.

\`\`\`tsx example-bad
import { useState } from "react";

type Member = { id: string; name: string };

export function MembersView({ members }: { members: Member[] }) {
  const [showPanel, setShowPanel] = useState(false);
  const [member, setMember] = useState<Member>();
  const manage = (next: Member) => {
    setMember(next);
    setShowPanel(true);
  };
  return (
    <>
      {members.map((each) => (
        <button key={each.id} onClick={() => manage(each)}>
          {each.name}
        </button>
      ))}
      <aside hidden={!showPanel}>{member?.name}</aside>
      <button onClick={() => setShowPanel(false)}>Close</button>
    </>
  );
}
\`\`\`

The table the finding rests on:

| \`showPanel\` | \`member\`             | Reached by                                 |
| ----------- | ---------------------- | ------------------------------------------ |
| false       | \`undefined\`            | the initial values                         |
| true        | \`member !== undefined\` | \`manage\`                                   |
| false       | \`member !== undefined\` | the close button's \`onClick\`; it keeps \`member\` |
| true        | \`undefined\`            | never                                      |

Closing the panel keeps the member, so the third row is reached. One state holds the three reached rows and cannot hold the fourth:

\`\`\`tsx example-good
import { useState } from "react";

type Member = { id: string; name: string };
type Panel = { status: "idle" } | { status: "member"; member: Member; open: boolean };

export function MembersView({ members }: { members: Member[] }) {
  const [panel, setPanel] = useState<Panel>({ status: "idle" });
  return (
    <>
      {members.map((each) => (
        <button key={each.id} onClick={() => setPanel({ status: "member", member: each, open: true })}>
          {each.name}
        </button>
      ))}
      {panel.status === "member" && <aside hidden={!panel.open}>{panel.member.name}</aside>}
      <button onClick={() => panel.status === "member" && setPanel({ ...panel, open: false })}>
        Close
      </button>
    </>
  );
}
\`\`\`

## Why it matters

Two separate states allow every combination of their values, and the code must avoid the ones it does not mean in every handler that sets either state. React's guide calls this a contradiction in state ([Avoid contradictions in state](https://react.dev/learn/choosing-the-state-structure#avoid-contradictions-in-state)): when one state holds the combinations, a handler cannot forget the other state, and TypeScript checks every case where it is read.

Once the combinations are one state, render each case once, in one \`switch\` or one component per case. A component per case starts with fresh state when the case changes ([Preserving and Resetting State](https://react.dev/learn/preserving-and-resetting-state)), so keep one component for cases that show the same form; the best-practices guide has an example.

### What "never" rests on

"Never" means that no write of the component makes the combination. The rule reads the writes; it does not say what the code is for.

It reads one function component at a time (a function with a capitalized name declared at module level, also inside \`memo\` or \`forwardRef\`), never a custom hook. The values of each state come from its type: each literal (\`true\`, \`null\`, \`"idle"\`, an enum member), and for a string or an array, empty or not; any other type is one kind of value. A state typed \`unknown\` takes its values from what is written to it (its initial value and every setter call), when each write has a type and its setter is only called. A test like \`!mode\` reads each literal's value, so an enum member of \`0\` is falsy. A setter call stores the values its argument's type allows.

The writes are read in runs: one synchronous run of a handler, an effect or a render, from its start to an \`await\`, a \`return\` or a step that can throw. When one run sets a state twice, the last value counts. React 18 and later apply every update of one run together under \`createRoot\` ([automatic batching](https://react.dev/blog/2022/03/29/react-v18#new-feature-automatic-batching)), so the rule reads the writes of one run as one step. It assumes this batching: under React 17, or with \`ReactDOM.render\`, updates outside React's event handlers apply one at a time, and the rule can miss a combination. A run ends at \`await\`, \`return\`, \`throw\` and each step that can throw after a write: a call, \`new\`, a read the types do not vouch for (an index that can be missing, \`!\`, a narrowing cast, an \`any\` value) and a \`for…of\` over something other than an array. It trusts the types for the rest: a property read of a typed value does not end a run, and a getter that throws is not followed. \`flushSync\` ends it too, and the callbacks of \`startTransition\`, a promise or a timer are runs of their own. A note names a run that ends at a step that can throw only when that end is what reaches the combination.

A state is open, and can take any of its values at any time, when its setter is passed to a child or stored, when it is set with an updater function (\`setCount((count) => count + 1)\`), or when a child or a call may change an array it holds. A combination it allows is then reached. A state that is never set to anything but its initial value is a constant and takes part in no finding.

Each finding points at one of the states it names, or at the setter call of a contradicting write.

## When it says “not checked”

Each of these is one “not checked” finding, and the rule goes on with the next component:

- A state whose type gives no values, set in the same function as another state. The message says why: its type is \`any\`; its type does not resolve (a package or a generated file is missing: install or generate it); it is typed \`unknown\` and a write has no type, is an updater function, or its setter is passed on, with the line.
- More combinations than the rule reads: the states set in one function are checked together, and the message gives their number when they have more than 4096 combinations.
- A write whose value TypeScript does not check: a non-null assertion (\`!\`), a type assertion, or an index into a record or an array without \`noUncheckedIndexedAccess\` (\`messages[error.message]\`). The value may be outside the state's type, so the combinations are not known.
- A loop with more paths than the rule follows, or a setter call the rule could not follow.

## What it does not catch

- Content kept while a dialog or a notice closes with an animation: the close leaves the data on purpose, and combining the states would blank it early. Keep both with an ignore comment that says so.
- Intent: two flags that are never set together today but may be later. The rule reads what the code does, not what it is for.
- States in a custom hook, in \`useReducer\`, in a class component or in a store.
- Relations between two values of the same kind (a count that equals a list's length).

## Getting the best from it

Each finding carries the data its claim rests on in \`evidence\` (findings JSON 1.2, with \`--format json\`), so a script or a reviewer can check it again without the rule:

- \`format\` (1) and \`scope\` (the file and the component);
- \`variables\`: the states, each with its classes of values;
- \`initial\` and \`moments\`: the initial values, and the writes of each synchronous run, with how it ends; an open state adds a run that may write any of its values at any time;
- \`writeSites\`, \`open\` and \`reads\`: every setter call (one that a later write in its run replaces names that write), the open states and why, and each read with the condition it is shown under;
- \`tuples\`: the combinations the claim is read on;
- \`claim\`: the set (\`reachable\`, or \`settled\` with each contradicting write and its repair) and the relations: the combinations outside it, the states that follow from another, and the pairs never set together;
- \`candidate\`: the first suggestion, with its new type and the map from each combination to a case.

## Turn it on or off

It checks a team convention, not a fact about the code: that a component keeps one state for values that change together. Turn it on with every convention rule of the loaded packs, or alone:

\`\`\`ts
conventions: true,
rules: { "${RULE_ID}": "info" }
\`\`\`

By default it reads every component. With \`components: "marked"\` it reads only the components with a comment above them:

\`\`\`tsx
// stateward-check ${RULE_ID}
export function AppLock() {
\`\`\`

An ignore comment above a component covers every finding of the rule inside it:

\`\`\`tsx
// stateward-ignore ${RULE_ID}: the notice keeps its text while it fades out
export function Notice() {
\`\`\`
`;

// ---- words -------------------------------------------------------------------------------------

/** How a class reads in a sentence: `null`, false, a non-empty string. */
export function classWords(id: string): string {
  switch (id) {
    case "true":
    case "false":
      return id;
    case "non-empty string":
    case "non-empty array":
      return `a ${id}`;
    case "value":
      return "set";
    default:
      return `\`${id}\``;
  }
}

/** The code that tests a variable against one class, or undefined when none is simple. */
export function testOf(name: string, id: string, equal: boolean): string | undefined {
  if (id === "true" || id === "false") return (id === "true") === equal ? name : `!${name}`;
  if (id === "[]") return `${name}.length ${equal ? "===" : ">"} 0`;
  if (id === "value" || id.startsWith("non-empty")) return undefined;
  return `${name} ${equal ? "===" : "!=="} ${id}`;
}

/** How a set of classes of `name` reads, among the classes `all` it takes. */
export function describe(
  name: string,
  classes: readonly string[],
  all: readonly string[],
): { words: string; test: string | undefined } {
  const rest = all.filter((id) => !classes.includes(id));
  const [only] = classes;
  const [other] = rest;
  const equal =
    classes.length === 1 && only !== undefined
      ? { words: `is ${classWords(only)}`, test: testOf(name, only, true) }
      : undefined;
  const notEqual =
    rest.length === 1 && other !== undefined
      ? { words: `is not ${classWords(other)}`, test: testOf(name, other, false) }
      : undefined;
  // The form that gives code to test with, the plain one when both do.
  const found = [equal, notEqual].find((form) => form?.test !== undefined) ?? equal ?? notEqual;
  if (found !== undefined) return found;
  return { words: `is ${classes.map(classWords).join(" or ")}`, test: undefined };
}

/** Up to 3 names, then how many more. */
export function shortList(names: readonly string[]): string {
  return names.length <= 3
    ? nameList(names)
    : `${names
        .slice(0, 3)
        .map((name) => `\`${name}\``)
        .join(", ")} and ${String(names.length - 3)} more`;
}

export function nameList(names: readonly string[]): string {
  const quoted = names.map((name) => `\`${name}\``);
  const last = quoted.pop();
  return quoted.length === 0 ? (last ?? "") : `${quoted.join(", ")} and ${last ?? ""}`;
}

/** Whether a class is one value written as code: a literal, `""` or `[]`. */
export function isLiteral(id: string): boolean {
  return id !== "value" && !id.startsWith("non-empty");
}

/**
 * The words for some classes of `name` among the classes `all` it takes: a literal as code,
 * else the code test that selects them, else words ("a non-empty string", "set").
 */
export type ValueWords = { kind: "literal" | "words" | "test"; text: string };

export function valueWords(
  name: string,
  classes: readonly string[],
  all: readonly string[],
): ValueWords {
  const [only] = classes;
  if (classes.length === 1 && only !== undefined && isLiteral(only)) {
    return { kind: "literal", text: classWords(only) };
  }
  const { test } = describe(name, classes, all);
  if (test !== undefined) return { kind: "test", text: `\`${test}\`` };
  return { kind: "words", text: classes.map(classWords).join(" or ") };
}

/** "`A` is never true", or "`x !== null` is never true" for a test. */
export function neverWords(name: string, words: ValueWords): string {
  return words.kind === "test"
    ? `${words.text} is never true`
    : `\`${name}\` is never ${words.text}`;
}

/** "`B` is `undefined`", or the test itself. */
export function isWords(name: string, words: ValueWords): string {
  return words.kind === "test" ? words.text : `\`${name}\` is ${words.text}`;
}

/** One state's part of a row: "`A` true", "`member !== undefined`". */
export function rowWords(name: string, words: ValueWords): string {
  return words.kind === "test" ? words.text : `\`${name}\` ${words.text}`;
}

/** "1 setter call", "3 reads". */
export function count(amount: number, one: string, many = `${one}s`): string {
  return `${String(amount)} ${amount === 1 ? one : many}`;
}

/** A name without its flag prefix, in lower camel case: `isUnlocking` gives `unlocking`. */
export function bareName(name: string): string {
  const bare = name.replace(/^(is|has|show|should)(?=[A-Z])/, "");
  return bare.charAt(0).toLowerCase() + bare.slice(1);
}

/** Why one state is not read, in a sentence about it: "its type is `any`". */
function causeWords(state: UnknownState, lineOf: (node: ts.Node) => number, own: boolean): string {
  const name = `\`${state.binding.state}\``;
  const its = own ? "its" : "the";
  const of = own ? "" : ` of ${name}`;
  const it = own ? "it" : name;
  switch (state.cause.kind) {
    case "any":
      return `${its} type${of} is \`any\``;
    case "unresolved":
      return state.cause.typeName === undefined
        ? `${its} type${of} does not resolve`
        : `${its} type \`${state.cause.typeName}\`${of} does not resolve`;
    case "untyped-write":
      return `line ${String(lineOf(state.cause.at))} sets ${it} to an untyped value`;
    case "updater":
      return `line ${String(lineOf(state.cause.at))} sets ${it} with a function`;
    case "setter-passed-on":
      return `${its} setter${of} is passed on at line ${String(lineOf(state.cause.at))}`;
    case "numbers":
      return `${it} takes a number literal and numbers`;
    case "open":
      return `${its} type${of} gives no values to read`;
  }
}

/** The "not checked" message for the states left out of the model: the cause of each. */
export function unknownMessage(
  states: readonly UnknownState[],
  lineOf: (node: ts.Node) => number,
): string {
  const [first] = states;
  if (first === undefined) return "";
  if (states.length === 1) {
    return `not checked: which combinations \`${first.binding.state}\` takes with the other states: ${causeWords(first, lineOf, true)}`;
  }
  const names = shortList(states.map((state) => state.binding.state));
  const kinds = new Set(states.map((state) => state.cause.kind));
  const why =
    kinds.size === 1 && kinds.has("any")
      ? "their types are `any`"
      : kinds.size === 1 && kinds.has("unresolved")
        ? "their types do not resolve"
        : states.map((state) => causeWords(state, lineOf, false)).join(", and ");
  return `not checked: which combinations ${names} take with the other states: ${why}`;
}

/** What makes each cause checkable, once per kind of cause. */
const CAUSE_HINTS: Readonly<Record<UnknownCause["kind"], string>> = {
  any: "give the state a type (`useState<string | null>(null)`)",
  unresolved: "install or generate the package that declares the type",
  "untyped-write":
    "give the value a type, or declare the state's type (`useState<string | null>(null)`)",
  updater: "declare the state's type (`useState<string | null>(null)`)",
  "setter-passed-on":
    "declare the state's type (`useState<string | null>(null)`): a setter passed on can store any value",
  numbers:
    "declare the state's type (`useState<number | null>(null)`): a number literal such as `0` cannot be told apart from other numbers",
  open: "declare the state's type (`useState<string | null>(null)`)",
};

export function unknownHint(states: readonly UnknownState[]): string {
  return [...new Set(states.map((state) => CAUSE_HINTS[state.cause.kind]))].join("; ");
}

export const LIMIT_HINT =
  "a limit of the rule, not a problem in the code; an ignore comment above the component turns the rule off there";

/** How each form of write TypeScript does not check reads, and what to do about it. */
export const GAP_FORMS: Readonly<Record<string, { words: string; hint: string }>> = {
  "non-null assertion": {
    words: "a non-null assertion (`!`)",
    hint: "the value may be outside the state's type: check it before setting it instead of asserting it",
  },
  "type assertion": {
    words: "a type assertion",
    hint: "the value may be outside the state's type: check it before setting it instead of casting it",
  },
  "unchecked index": {
    words: "an unchecked index",
    hint: "the key may be missing: check it before setting the value (`?? fallback`), or turn on `noUncheckedIndexedAccess`",
  },
};
