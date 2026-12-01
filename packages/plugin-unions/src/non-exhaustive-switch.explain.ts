/** The rule page of `unions/non-exhaustive-switch` (`stateward explain`, docs/rules). */
export const EXPLAIN = `# unions/non-exhaustive-switch

A \`switch\` over a union without a \`default\` lists every case, so a case added later is reported where it is not handled.

\`\`\`ts example-bad
type Folder = "inbox" | "archive" | "newsletters";

export function open(folder: Folder, show: (title: string) => void): void {
  switch (folder) {
    case "inbox":
      show("Inbox");
      break;
    case "archive":
      show("Archive");
      break;
  }
}
\`\`\`

Give the case its own \`case\`:

\`\`\`ts example-good
type Folder = "inbox" | "archive" | "newsletters";

export function open(folder: Folder, show: (title: string) => void): void {
  switch (folder) {
    case "inbox":
      show("Inbox");
      break;
    case "archive":
      show("Archive");
      break;
    case "newsletters":
      show("Newsletters");
      break;
  }
}
\`\`\`

Or, when the case needs no code, add a \`default\` that allows it. The check is plain TypeScript, so \`tsc\` also fails when \`folder\` can be anything else in the \`default\`:

\`\`\`ts
    default:
      void (folder satisfies "newsletters");
\`\`\`

The quick fixes write either one: "Add the missing case" adds \`case "newsletters":\`, and "Allow "newsletters" in \`default\`" writes the \`satisfies\` line. \`check --fix\` applies neither: which one is right is a decision about the code.

When TypeScript already reports the missing case (the \`switch\` ends a function that must return a value: TS2366, or TS7030 with \`noImplicitReturns\`), stateward does not report it again.

Any use in the \`default\` that TypeScript checks against a type holding only cases no \`case\` names is read the same way, from the type of the place: the value (or, for \`switch (event.type)\`, \`event\`) given to a typed variable (\`const cancel: CancelEvent = event\`), a typed parameter, or \`satisfies\`. A new member of the union then fails to compile there. A use checked against a wider type, such as the whole union, proves nothing. \`folder satisfies never\` in a \`default\` is read like a plain \`default\`.

## Why it matters

A \`switch\` without a \`default\` runs none of its code for a case it does not list. When \`Folder\` gains \`"spam"\`, the code still compiles and opening spam shows nothing. With the rule on, \`"spam"\` is reported at every \`switch\` that does not handle it or allow it.

## What it does not catch

- A \`switch\` over a type with no fixed set of values (\`string\`, \`number\`, an object), \`switch (true)\` and \`switch (typeof x)\`.
- A union declared in a package or in TypeScript's lib, unless \`projectTypesOnly\` is \`false\`.
- A \`default\` that handles cases no \`case\` names, unless \`conventions: true\` or \`hiddenCases\` turns that check on (below).
- An \`if\` chain. To make one handle every case, end it with \`else { status satisfies never; }\` (TypeScript enforces it) or write it as a \`switch\`.

## Getting the best from it

**A \`default\` that handles cases nobody allowed.** A \`default\` takes every case the \`switch\` does not list, including the ones added later: with \`default: return "Mail";\`, a new \`"spam"\` is titled "Mail" and nothing reports it. Requiring each such case to be listed or allowed in the \`default\` is a team convention, not a fact about the code: most \`default\`s mean "everything else" on purpose. So it is reported only with \`conventions: true\` in the config, or with the option \`hiddenCases: true\`:

\`\`\`text
error[unions/non-exhaustive-switch]: the \`default\` of the \`switch\` on \`folder\` takes "newsletters", which no \`case\` names
\`\`\`

The same two fixes apply: a \`case\` of its own, or \`void (folder satisfies "newsletters");\` in the \`default\`. A \`default\` that cannot be reached because every case is listed is correct and not reported. A \`default\` of a union stated open (below) is always checked.

**Open unions.** A union that comes from outside the code (a status from a server, an event type from a package) can gain members at run time. State it where it enters, with a type in your \`src/guarantees.ts\`:

\`\`\`ts
export type OpenUnion<T = unknown> = T & { readonly "__guarantee:open-union"?: true };

export type OrderStatus = OpenUnion<"pending" | "paid" | "shipped">;
\`\`\`

Every \`switch\` on an \`OrderStatus\` must then have a \`default\` that handles a value it does not list; a \`switch\` without one is an error:

\`\`\`text
error[unions/non-exhaustive-switch]: \`switch\` on \`status\` does not handle a value outside \`OrderStatus\`, which is open
\`\`\`

\`stateward guarantees\`, the hover and the code lens list each open union with its switches.

The \`default\` must handle the value: one that only throws, only calls a function that never returns: one typed \`never\` (\`assertNever(status)\`), or a function of the project that always throws whatever its type says (a function, an object's or a class's method, one written and called in place), as a statement, kept in a variable or returned, only awaits \`Promise.reject(…)\`, falls out of the \`switch\` into code that throws, only calls an assertion function with \`false\` (\`invariant(false, …)\`), only returns \`Promise.reject(…)\` or \`new Promise((_, reject) => reject(…))\` from a function that returns a promise, or only checks the value against \`never\` (\`const unreachable: never = status\`), is reported (\`the default throws on a value outside OrderStatus\`), because the union says such a value may come. Return or set a fallback value, or remove \`OpenUnion\`. A \`default\` handles the value only when it ends in a returned value, a statement or an \`if\`, or falls out into code that does; any other ending (another assertion such as \`invariant(known(status), …)\`, a rejection returned from a function that does not return a promise, a loop, a \`try\`) reads "not checked". A \`switch\` on the value is read, and so is a lookup with a fallback (\`labels[status] ?? status\`): every other place the code decides by it reads "not checked" there, with or without a final \`else\` (an \`if\` or \`if\`/\`else\` chain, a \`switch (true)\` with comparisons, a \`?:\`, a comparison kept in a value, a lookup by the value with no fallback such as \`labels[status]\`, an \`in\` test, a call that decides by it such as \`list.includes(status)\`, \`map.get(status)\`, \`Object.is(status, …)\`, \`pattern.test(status)\`, \`Reflect.get(labels, status)\` or \`Object.hasOwn(labels, status)\`, a method called on it such as \`status.startsWith("p")\`, a \`switch\` on a value made from it such as \`status as string\`, \`String(status)\` or \`status.toLowerCase()\`). For an open union no setting or \`ignore\` option silences a finding, and an ignore comment hides it from \`check\` but leaves the guarantee "not proven: 1 ignored".

**Enum members by name.** A \`case "person":\` on an enum with \`PERSON = "person"\` handles that member at run time, and the rule counts it. TypeScript does not narrow an enum by its value, so it cannot check that \`switch\`: each such case gets an info with a quick fix, \`case StakeholderTypes.PERSON:\` (kind \`enum-value\`).

A \`switch\` without a \`default\` that misses more than 5 cases (\`maxHidden\`), or a \`default\` that handles more (with \`hiddenCases\`), is reported as info: it often means "everything else". To keep a \`switch\` without a \`default\` unreported, set its kinds' severity: \`severities: { missing: "off", "many-missing": "off" }\`. To accept one \`switch\` with a reason, put \`// stateward-ignore unions/non-exhaustive-switch: <why>\` above it.

## Turn it on or off

\`\`\`ts
rules: { "unions/non-exhaustive-switch": "off" } // or "warning"
rules: { "unions/non-exhaustive-switch": ["error", { ignore: ["*Event"], maxHidden: 3 }] }
rules: { "unions/non-exhaustive-switch": ["error", { hiddenCases: true }] } // the convention alone
\`\`\`

Before 1.2 this rule was \`unions/default-hides-cases\`; the old id still works, with a warning.
`;
