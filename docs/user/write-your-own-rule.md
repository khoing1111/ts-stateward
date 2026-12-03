# Write a rule of your own

A team convention that no pack checks, such as a size limit, a naming rule or a banned call, can be
written as a rule. The rule is a file in the app's repository, loads from `stateward.config.ts`, and
reports in the terminal and in VS Code like any other. Check the [rule pages](../rules/) first; an
existing rule may already offer it as an option.

A rule needs stateward installed ([install.md](install.md)) and `@stateward/core` at the same
version as `stateward`:

```bash
npm install --save-dev @stateward/core
```

[examples/basic/stateward-rules/team.ts](../../examples/basic/stateward-rules/team.ts) is a complete
example.

## 1. Write the rule

This rule, in `stateward-rules/team.ts`, warns when a union has more members than the team's
limit:

```ts
import ts from "@stateward/core/typescript";
import { definePlugin, defineRule, option } from "@stateward/core";

export const maxUnionMembers = defineRule({
  kind: "file", // looks at one file at a time
  meta: {
    description: "A type alias whose union has more members than the team's limit.",
    defaultSeverity: "warning",
    tier: "core",
    group: "unions", // a config can set a whole group at once
    options: {
      max: option.number({ default: 12, min: 1, integer: true, description: "Most members." }),
    },
    explain: "# team/max-union-members\n…", // the page `stateward explain` shows, in Markdown
  },
  check(ctx) {
    const visit = (node: ts.Node): void => {
      if (ts.isTypeAliasDeclaration(node) && ts.isUnionTypeNode(node.type)) {
        const count = node.type.types.length;
        if (count > ctx.options.max) {
          ctx.report({
            node: node.name,
            message: `\`${node.name.text}\` has ${String(count)} members; above ${String(ctx.options.max)}, switches over it get hard to keep complete`,
            hint: "split it into nested unions by kind",
          });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(ctx.sourceFile);
  },
});

export const team = definePlugin({
  name: "team",
  description: "This team's own rules.",
  rules: { "max-union-members": maxUnionMembers },
});
```

Import TypeScript from `@stateward/core/typescript`, not the app's `typescript`. Another version
numbers the syntax kinds differently, so its checks match nothing; stateward warns when a rule does
this.
To ask about types, use `ctx.types`, not TypeScript's type checker.

A rule that looks across files uses `kind: "project"`;
[`ownership/state-written-outside-owner`](../../packages/plugin-ownership/src/state-written-outside-owner.ts)
is an example.

## 2. Load it

Add the plugin to `stateward.config.ts`. The rule's id is the plugin's name, a slash, and its key:

```ts
import { defineConfig } from "stateward";
import { team } from "./stateward-rules/team.js";

export default defineConfig({
  plugins: [team],
  rules: { "team/max-union-members": ["warning", { max: 12 }] },
});
```

## 3. Run it

```bash
npx stateward check --rule team/max-union-members
```

```text
warning[team/max-union-members]: `AppEvent` has 13 members; above 12, switches over it get hard to keep complete
 --> src/events.ts:2:13
  |
2 | export type AppEvent =
  |             ^^^^^^^^
  = fix: split it into nested unions by kind
        type AppEvent = UserEvent | SystemEvent;
        type UserEvent = Click | Key | …;
        type SystemEvent = Load | Timeout | …;
  = docs: stateward explain team/max-union-members

1 warning in 5 files (1.2 s). Run `stateward explain <rule>` for details.
```

## 4. Test it

Put a small project in a folder (a `tsconfig.json` and a file or two) and check it with
`checkFixture`. `expectMessageStandard` fails when a message breaks the rules in
[Writing the message](#writing-the-message).

```ts
import { checkFixture, expectMessageStandard } from "@stateward/core/testing";
import { expect, it } from "vitest";
import { team } from "./team.js";

it("flags a union above the limit", () => {
  const { findings } = checkFixture("stateward-rules/fixtures/big", [team], {
    "team/max-union-members": ["warning", { max: 3 }],
  });
  expectMessageStandard(findings);
  expect(findings.map((finding) => finding.message)).toEqual([
    "`Big` has 4 members; above 3, switches over it get hard to keep complete",
  ]);
});
```

Test each option value that changes the result, and code the rule must leave alone.

## Options

Declare each option in `meta.options`. `ctx.options` holds the values, typed, with defaults filled
in.

| Builder                                                          | `ctx.options` holds                   |
| ---------------------------------------------------------------- | ------------------------------------- |
| `option.boolean({ default, description })`                       | `boolean`                             |
| `option.number({ default, description, min?, max?, integer? })`  | `number`                              |
| `option.string({ default, description, oneOf? })`                | `string`, or one of the `oneOf` values |
| `option.strings({ default, description })`                       | `readonly string[]`                   |
| `option.record({ default, description })`                        | names mapped to lists of strings      |
| `option.severities({ kinds, description })`                      | a severity per kind of finding        |

The config's types reject an unknown option or a value of the wrong type in the editor. Limits such as `min`
are checked when stateward runs:

```text
rules["team/max-union-members"].max must be a whole number of at least 1, got 0
```

A rule without `meta.options` refuses any option.

## Writing the message

- **`message`**: what is wrong, naming the user's code in backticks, one line of at most 100
  characters. No "You", no "!".
- **`hint`**: the change to make, one line of at most 140 characters, optionally followed by up to
  4 lines of fixed code, each indented by 4 spaces.
- **`related`** (`{ node, message }`): other places that matter, such as where a value was created.
- Longer explanation goes in `meta.explain`.

## Quick fixes

Offer a fix only when there is one clear change. A fix is a title and text edits:

```ts
ctx.report({
  node,
  message,
  hint,
  fixes: [
    {
      title: "Remove the `default`",
      edits: [{ location: { file: ctx.file, start, end }, newText: "" }],
      safe: true,
    },
  ],
});
```

stateward applies a fix to a copy of the code first and does not offer it if it adds a TypeScript
error on the lines it changes. `safe: true` says the fix cannot change behaviour, so `check --fix`
applies it; other fixes are offered in the editor only. When the code can be written several ways,
list the others in `alternatives`; stateward offers the first that compiles.

```ts
fixes: [{ ...checkOnObject, alternatives: [checkOnLocalConst] }],
```

## When the rule cannot tell

When the rule cannot decide about some code, call `ctx.unknown({ message, hint, node })` instead of
reporting nothing. The place then shows as not checked, not as a pass.

Core's helpers give what they could not read as an `Unread` (`{ kind: "unread", reason, hint? }`),
never a guess, and `unreadFinding` turns one into the standard message:

```ts
import { followBounded, packageVersionOf, unreadFinding, versionSatisfies } from "@stateward/core";

// The installed copy or a lockfile entry gives the exact version, else package.json's range.
// Ask the question the rule depends on: a range answers only when all its versions agree.
const legacy = versionSatisfies(packageVersionOf(ctx, "typeorm"), "<0.3.0");
if (typeof legacy === "object") {
  ctx.unknown({ ...unreadFinding(legacy, { what: "whether `findOne` loads it", hint: "…" }), node });
}

// Up to 4 steps; past that, or back where it started, the result is an `Unread`.
const base = followBounded(start, (at) => ({ kind: "next", next: parentOf(at) }), {
  limit: 4,
  noun: "base classes",
});
```

## What a pack adds besides rules

A pack can give stateward what it knows of its library, so that core and the other packs name none
of it:

- `facts`: what the library's functions do, in the config's `facts` shape
  ([config.md](config.md#facts)). The React pack says its hooks throw nothing and that `useEffect`
  calls the cleanup its function returns; another pack reads that with `callFactOf(call, ctx)`.
- `defaultExclude`: test files only that library names in its own way, added to the default
  `exclude` while the pack is loaded. Common conventions (`*.spec.*`, `e2e/`) are in core's
  defaults already.
- `renamed`: rule ids a release renamed, old id to new id. A config, an ignore comment, the
  rollout file and the baseline that use the old id still work, with a warning. A rule that moved
  to another pack is listed by both packs.
- `removed`: rule ids a release removed, with the add-ons of the same id. A config, an ignore
  comment, the rollout file and the baseline that name one still work: the entry has no effect,
  and the config gets a warning that says to delete it.

The platform (TypeScript's lib, Node's types and what the config's `platform` adds) is one list in
core: `ctx.types.isPlatformName(name)` asks whether a name is the platform's own, so a project's
`Promise` or `setTimeout` is not read as the platform's.

## Read what another pack works out

A project rule can read an analysis another pack publishes, instead of working it out again. The
errors pack publishes `errors/throws`. Name what the rule reads in `reads`, and import the
analysis's type (only its type) from the pack:

```ts
import { defineRule } from "@stateward/core";
import type { NoOptions } from "@stateward/core";
import type { ThrowsAnalysis } from "@stateward/plugin-errors";

type Handlers = readonly { id: string; start: number; end: number }[];

export const handlersThrow = defineRule<Handlers, NoOptions, string, { "errors/throws": ThrowsAnalysis }>({
  kind: "project",
  meta: { /* … */ },
  reads: ["errors/throws"],
  summarize(ctx) {
    /* the handlers of the file, each with ctx.types.symbolAt(name)?.id and where it is */
  },
  check(summaries, ctx) {
    const { functions } = ctx.analyses["errors/throws"];
    for (const [file, handlers] of summaries) {
      for (const handler of handlers) {
        const thrown = functions[handler.id]?.throws.classes ?? [];
        if (thrown.some((one) => one.certain && one.id === "builtin:TypeError")) {
          ctx.report({ message: "…", hint: "…", location: { file, start: handler.start, end: handler.end } });
        }
      }
    }
  },
});
```

A rule that types its analyses must list each of them in `reads`, and only them: the compiler
says so otherwise.

`errors/throws` has two parts:

- `functions`: every named function of the project, by the id `ctx.types.symbolAt(name)` gives
  its declaration. Each has its `name`, its `location`, and what calling it `throws` and what the
  promise it returns `rejects` with. Each of the two lists its `classes`, each as `{ id, certain }`
  (`certain` is false when a test the analysis does not read may have handled it; the errors
  pack's own rules report only the certain ones; `origin`, when the code makes the error, is
  where: the `throw` (`kind: "throw"`), or the call of the platform or a package that throws it
  (`kind: "call"`, with the function's `text`), in the deepest function the analysis follows it
  to), and `unknown`: the places it could not follow,
  each with its `location`, its `text`, the `reason` and, for a package's facts, the `package`.
  `more` is there when there were more such places than listed.
- `classes`: every class those lists name, and every class they extend, by id, each with its
  `name`, the id of its `parent` (null for none) and `open` when what it extends is not known.

A class id is `builtin:<Name>` for a class of the platform (`builtin:TypeError`; a named
`DOMException` is `builtin:DOMException:AbortError`), `package:<name>#<Class>` for a package's
class (`package:axios#AxiosError`), and the id `ctx.types.symbolAt(name)` gives for a class of
the project. Do not build ids yourself: `classIdOf(ctx.types, name)` from `@stateward/core` names
a class in your code (`@Catch(NotFoundError)`) as the analysis does. Import only types from the
errors pack.

The errors pack must be in `plugins`, and its own rules may be off: stateward works the analysis
out once per check, however many rules read it. Without the pack, the rule reports one finding
that says it is not checked and names the pack to add. List the pack as a peer dependency of
yours. The rule is checked again when the analysis changes: an edit that changes what a called
function throws re-checks it, and so does an edit above a function, since the analysis keeps
where each function and each unknown place is.

A pack publishes an analysis with `analyses: { <name>: { summarize, solve } }` in
`definePlugin`: `summarize` reads one file and returns JSON, as a project rule's does, and `solve`
takes every file's summary and returns the analysis as JSON. Export its type from the pack's entry
point; rules read it as `"<pack>/<name>"`. The pack's own rules that read it can also have its
summaries, `ctx.analysisSummaries("<pack>/<name>")`, instead of each keeping a copy of the same
facts; such a rule is checked again when one of those summaries changes. A rule of another pack
reads only the solved analysis.
