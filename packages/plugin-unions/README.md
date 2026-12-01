# @stateward/plugin-unions

The `unions` pack of [stateward](https://github.com/khoing1111/ts-stateward#readme). It finds a `switch` or `if` chain that misses a case of a union, today or after someone adds one, and a tag that cannot tell the cases apart.

## Contents

- [Turn it on](#turn-it-on)
- [Rules](#rules)

<!-- generated:setup -->

## Turn it on

```bash
npm install --save-dev stateward @stateward/plugin-unions
```

```ts
// stateward.config.ts
import { defineConfig } from "stateward";
import { unions } from "@stateward/plugin-unions";

export default defineConfig({
  plugins: [unions()],
  preset: "recommended", // or "strict"
});
```

`npx stateward init` writes this for you. A preset turns on the core and coverage rules; without one
no rule is on.

One rule's severity (`error`, `warning`, `info` or `off`), and its options, go under `rules`:

```ts
rules: {
  "unions/ambiguous-discriminant": "warning",
  // a severity and options; this option is at its default, the rule's page lists them all
  "unions/non-exhaustive-switch": ["error", { maxHidden: 5 }],
},
```

Every key of the config: [config.md](https://github.com/khoing1111/ts-stateward/blob/main/docs/user/config.md).

<!-- /generated:setup -->

<!-- generated:rules -->

## Rules

| Rule | What it finds | Details | Kind | `recommended` | `strict` |
| --- | --- | --- | --- | --- | --- |
| [non-exhaustive-switch](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/unions/non-exhaustive-switch.md) | a `switch` over a union that misses a case; with `conventions: true`, also a `default` that handles a case nobody allowed | A `switch` over a union without a `default` lists every case, so a case added later is reported where it is not handled. | Core | error | error |
| [ambiguous-discriminant](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/unions/ambiguous-discriminant.md) | a tag like `kind` that is `string` in one member, so a test on it does not pick a member | A tag like `kind` tells the members of a union apart only when every member gives it a literal; a member where it is `string` makes every test on it ambiguous. | Coverage | info | error |

**Core** rules are on in every preset. **Coverage** rules point at code whose types do not say
enough for stateward to check it; they are info under `recommended` and errors under `strict`.
**Convention** rules check a team convention, not a fact about the code: they stay off until the
config sets `conventions: true` or names the rule under `rules`; a convention rule that reads only what the project states is on, and silent until the project states something. **Add-on** rules stay off until
you list their add-on in `addons`. The table shows the severity of both once they are on. A rule marked (heuristic) judges from patterns in the code, not only from types, so
it can be wrong and is never an error unless you make it one.

Each rule's page shows an example with what stateward prints for it, the fix, why it matters, what it misses, and its options. The pack's page: [docs/packs/unions.md](https://github.com/khoing1111/ts-stateward/blob/main/docs/packs/unions.md). Every pack's rules: [the rules index](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/README.md).

<!-- /generated:rules -->
