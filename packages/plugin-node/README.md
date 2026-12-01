# @stateward/plugin-node

The `node` pack of [stateward](https://github.com/khoing1111/ts-stateward#readme), for Node and TypeScript backends. It needs nothing but Node and TypeScript. It finds a call that accepts an `AbortSignal` and is not given the one in scope, so cancelling the caller does not stop it, and data from `JSON.parse`, a `fetch` response's `json()` or `process.env` used as a type without a type guard, an assertion function or a parser.

The pack is experimental: its findings have not yet been measured on enough real projects. Request bodies read through a framework are checked by that framework's pack (`nestjs/input-type-mismatch`).

## Contents

- [Turn it on](#turn-it-on)
- [Rules](#rules)

<!-- generated:setup -->

## Turn it on

```bash
npm install --save-dev stateward @stateward/plugin-node
```

```ts
// stateward.config.ts
import { defineConfig } from "stateward";
import { node } from "@stateward/plugin-node";

export default defineConfig({
  plugins: [node()],
  preset: "recommended", // or "strict"
});
```

`npx stateward init` writes this for you. A preset turns on the core and coverage rules; without one
no rule is on.

One rule's severity (`error`, `warning`, `info` or `off`), and its options, go under `rules`:

```ts
rules: {
  "node/abort-signal-not-passed": "warning",
  // a severity and options; this option is at its default, the rule's page lists them all
  "node/external-data-not-validated": ["warning", { level: "casts" }],
},
```

Add-on rules stay off until you list their add-on:

```ts
addons: ["node/abort-signal-not-passed", "node/external-data-not-validated"],
```

- `node/abort-signal-not-passed`: `abort-signal-not-passed`
- `node/external-data-not-validated`: `external-data-not-validated`

Every key of the config: [config.md](https://github.com/khoing1111/ts-stateward/blob/main/docs/user/config.md).

<!-- /generated:setup -->

<!-- generated:rules -->

## Rules

| Rule | What it finds | Details | Kind | `recommended` | `strict` |
| --- | --- | --- | --- | --- | --- |
| [abort-signal-not-passed](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/node/abort-signal-not-passed.md) | a call that accepts an `AbortSignal` and is not given the one in scope | A function that has an `AbortSignal` calls a function that accepts one without passing it: cancelling the function does not stop that call. | Add-on `abort-signal-not-passed` | warning | warning |
| [external-data-not-validated](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/node/external-data-not-validated.md) | external data used as a type without validation | External data (`JSON.parse`, a `fetch` response's `json()`, `process.env`, and package values the config's `facts` state as `external`) used as a type without a type guard, an assertion function or a parser: nothing checks it when the program runs. By default only type assertions are reported. | Add-on `external-data-not-validated` | warning | warning |

**Core** rules are on in every preset. **Coverage** rules point at code whose types do not say
enough for stateward to check it; they are info under `recommended` and errors under `strict`.
**Convention** rules check a team convention, not a fact about the code: they stay off until the
config sets `conventions: true` or names the rule under `rules`; a convention rule that reads only what the project states is on, and silent until the project states something. **Add-on** rules stay off until
you list their add-on in `addons`. The table shows the severity of both once they are on. A rule marked (heuristic) judges from patterns in the code, not only from types, so
it can be wrong and is never an error unless you make it one.

Each rule's page shows an example with what stateward prints for it, the fix, why it matters, what it misses, and its options. The pack's page: [docs/packs/node.md](https://github.com/khoing1111/ts-stateward/blob/main/docs/packs/node.md). Every pack's rules: [the rules index](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/README.md).

<!-- /generated:rules -->
