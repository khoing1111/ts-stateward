# Upgrading

The changes an app needs when it moves to a newer stateward. For a new install, see
[quick-start.md](quick-start.md).

## From 1.3.0 to 1.3.1

Nothing to change in your config or code. The results cache has a new format, so the first run
after upgrading is cold: it checks every file again, and the runs after it reuse the results.

## From 1.2 to 1.3

Update `stateward` and every pack together (`npm install --save-dev stateward@1.3.0` and the same
version for each pack). Then:

1. **Two rules are removed:** `errors/narrow-try` (an add-on) and `ownership/resource-not-released`.
   Whether a `try` is too wide, or a value is released, depends on intent or on code stateward does
   not own, so neither could be checked reliably. A config, `addons`, an ignore comment,
   `stateward.rollout.json` or a baseline that names one still loads. The config gets "`<id>` was
   removed from stateward and has no effect; delete it from `<file>`", and an ignore comment gets
   "ignore comment is not needed: `<id>` was removed from stateward". Delete the lines to clear them.
2. **`Release<T>` is no longer a guarantee.** `stateward guarantees` does not list it and nothing
   reads the marker: delete it from `src/guarantees.ts`. A `facts` line with `returns: "release"` or
   `returns: { release: "<method>" }` stays, and `react/effect-missing-cleanup` reads it.
3. **Two rules are off by default.** Fewer than 86% of their findings on real projects were right,
   so `recommended` and `strict` no longer turn them on:

   | Rule                            | Findings right on real projects |
   | ------------------------------- | ------------------------------- |
   | `errors/result-unchecked`       | 0% (0 of 5)                     |
   | `errors/catch-hides-unexpected` | 57% (4 of 7)                    |

   To keep one on, list it in `addons` (`addons: ["errors/result-unchecked"]`) or set it in `rules`.
   A setting in `rules` works as before, and `check` says so in one info line: "`errors/result-unchecked`
   is off by default since 1.3 (right 0% of the time on real projects); your config turns it on".
   The new [NestJS](../packs/nestjs.md), [TypeORM](../packs/typeorm.md) and [Node](../packs/node.md)
   packs ship five more rules as add-ons for the same reason; each rule's page gives its figure.
4. **Team conventions are off until you turn them on.**
   - `react/index-key-on-reordered-list` is now `react/convention/index-key-on-reordered-list`. The
     old id still works in `rules`, ignore comments, `stateward.rollout.json` and the baseline, with a
     warning that names the new one; `check --fix` renames it in the config. The rule is off in every
     preset: set it in `rules` to keep it.
   - `unions/non-exhaustive-switch` reports a `default` that handles cases no `case` names (kinds
     `hidden` and `many-hidden`) only with its option `hiddenCases: true`. A switch without a
     `default` that misses a case, and every switch over an `OpenUnion`, are checked as before.
   - `conventions: true` in the config turns on both ([config.md](config.md#conventions)).
   - An ignore comment written for a `hidden` or `many-hidden` finding ignores nothing while
     `hiddenCases` is off. `check` says so: "ignore comment ignores nothing in this config:
     `unions/non-exhaustive-switch` has `hiddenCases` off". Its quick fix still removes the comment,
     but `check --fix` does not apply it: turn the option on to keep the comment, or delete it.
5. **Package calls are known only by their contract.** stateward no longer reads a package's
   JavaScript, or the `@throws` tags in its `.d.ts`. A package call that no `facts` line states is
   "its errors are not stated": `errors/catch-misses-error` adds a note to its finding, and
   `errors/throws-doc-mismatch` shows "not checked" with the line to add. Findings that came from a
   package's code can go, and new "not checked" places can appear. `npx stateward coverage --facts`
   lists the calls that decide the most findings, with a block to paste into `facts`.
6. **Check your `facts` lines:**
   - **Strict kinds.** `throws` states what a call throws before it returns; `rejects` what the
     promise it returns rejects with. A line of the other kind leaves the call not stated: a
     `throws` line for a function that returns a promise (1.2's style) gives "its `facts` line
     states no `rejects`, the kind its promise needs"; add `rejects` to it. A
     `rejects` line for a function that cannot return a promise is a warning that says to use
     `throws`.
   - **Keys as you import them.** A key is the module as your files import it (`"node:path"` and
     `"path"` are the same), then an export and its members (`Observable.subscribe`). A member's own
     name alone is no longer a key (`hget` is `RedisCommander.hget`). A name the module does not
     have is a warning with the closest one: "`ioredis` has no function `Redis.hget`; did you mean
     `RedisCommander.hget`?".
   - **Class and package lines.** `"Repository.*"` states every method of a class (an inherited one
     only when it is called on a value of the class) and `"*"` every function a module exports,
     with the methods its own package declares on the classes it exports. The most specific line
     wins whole: a function's, then its class's, then its package's ([config.md](config.md#facts)).
   - **Versions.** `"@versions": "^1.7.0"` in a block applies its lines only to those versions.
   - **`reads` is not a fact.** Builds from the repository between 1.2.2 and 1.3.0 accepted it; a
     line with it loads with a warning that it has no effect. Delete it.
   - **RTK Query's `cacheEntryRemoved`** no longer ships as `neverRejects`. Add the line to your
     config if your RTK Query version exports its type.
7. **Names that no longer count by themselves.** Set these options to keep what 1.2 read by name:
   - `react/effect-missing-cleanup`: `subscribeMethods` is empty by default (1.2: `["subscribe",
     "on"]`).
   - `react/closure-reads-stale-state`: `listenerMethods` is empty by default (1.2:
     `["addEventListener", "on", "once", "subscribe", "addListener"]`); the platform's
     `addEventListener` is always read.
   - `react/effect-response-race`: RTK Query hooks keep their identity only when named in
     `stableHooks`. 1.2 took the trigger of `use…Mutation()` and `useLazy…Query()`, and
     `refetch`, to keep it, and not `data`. To keep that, name those members (an entry with the
     hook alone takes its whole result as stable, `data` included):
     `stableHooks: ["use*Query.refetch", "use*Mutation[0]", "useLazy*Query[0]"]`. React Router's
     `useNavigate()` is no longer taken to keep its identity.
   - `react/effect-missing-cleanup`, `react/closure-reads-stale-state` and
     `react/timer-runs-after-unmount`: a `setInterval` or `setTimeout` that a package's types declare
     as a global (a native runtime's types do) is not the platform's until the config's `platform`
     lists the package. Until then the place is "not checked", with the line to add:
     `platform: ["<package>"]`.
   - `async/pending-state-stuck-on-failure`: an axios, ky, ofetch, got, node-fetch or superagent call
     rejects only when a `facts` line says so; until then the place is "not checked".
   - `errors/result-unchecked`, if you keep it on: a test on a name other than `error`, `data`,
     `ok` or `success` counts once it is listed in `failureNames` or `successNames`.
8. **`reactCompiler`.** stateward no longer reads `babel-plugin-react-compiler` or
   `react-compiler-runtime` from `package.json`. If the React Compiler builds the app, set the option
   on both rules, or they report values the compiler keeps stable:

   ```ts
   rules: {
     "react/dependency-changes-every-render": ["warning", { reactCompiler: true }],
     "react-context/provider-value-changes-every-render": ["error", { reactCompiler: true }],
   },
   ```

   A context stated `Stable` is proven from the code with or without the option, since the compiler
   can skip a component. A value written in the render, such as an inline literal
   (`value={{ user, setUser }}`), is now reported for it even when the compiler builds the app; 1.2
   accepted it there. Build it with `useMemo` over values that keep their identity (setters,
   `dispatch`, refs, module constants).

9. **Fewer files are checked.** The default `exclude` also skips `*.e2e-spec.*`,
   `*.integration-spec.*`, files in an `e2e` folder, and the test files your Jest or Vitest config
   names (`testMatch`, `testRegex`, `test.include`). Findings in those files go away. To check
   them, set `exclude` to a list of your own: it replaces the defaults
   ([config.md](config.md#include-and-exclude)).
10. **The JSON output has new fields.** `check --format json` always has a top-level `unstated` (a
    count, `0` included). A place not checked can have `needs` (the `facts` lines that would decide
    it: `module`, `name`, `version`, `states`) and `unnamed` (calls no `facts` key can name: `name`,
    `reason`). A script that rejects unknown fields needs to accept them.
11. **Clean up the baseline**, if there is one: `npx stateward baseline --prune` drops the entries of
    the removed rules. Entries of the renamed rule match by rule, file and count until
    `npx stateward baseline` writes them again.

## From 1.1 to 1.2

Update `stateward` and every pack together (`npm install --save-dev stateward@1.2.0` and the same
version for each pack). Then:

1. **Rename four rules.** The old ids still work, with a warning that names the new one, in
   `rules`, `overrides`, `// stateward-ignore` comments (the warning has a quick fix),
   `stateward.rollout.json` and the baseline; `check --fix` renames them in the config:

   | Old id                                      | New id                                              |
   | ------------------------------------------- | --------------------------------------------------- |
   | `unions/default-hides-cases`                | `unions/non-exhaustive-switch`                      |
   | `unions/tag-does-not-discriminate`          | `unions/ambiguous-discriminant`                     |
   | `records/table-type-too-loose`              | `records/ambiguous-table`                           |
   | `react/provider-value-changes-every-render` | `react-context/provider-value-changes-every-render` |

   The last rule moved to the react-context pack. A config that sets it but does not load
   `reactContext()` gets a warning that says to add the pack or remove the line; the setting is
   ignored until then.

2. **Remove `unions/if-chain-misses-case`.** Delete it from `rules`, ignore comments and
   `stateward.rollout.json`; a config that names it stops with "unknown rule". A chain that must
   handle every case can end with `else { status satisfies never; }`, which TypeScript checks.
3. **Expect the switch rule to work the other way round.** With `unions/non-exhaustive-switch` on,
   a `default` handles no case unless it is allowed: `default: void (type satisfies "newsletters");`.
   - A `default` that cannot be reached is no longer reported: nothing to add.
   - `status satisfies never;` lines may stay; they are read like a plain `default`.
   - A project's own `never` helper (`ensureNever(status)`) is no longer needed by stateward and
     can go.
   - The kind `complete` is gone from `severities`; remove it if the config sets it.
   - A `switch` without a `default` that misses a case is reported (kind `missing`), unless
     TypeScript already reports it. Add the case, or `default: void (status satisfies "failed");`.
4. **Optional: rewrite `src/guarantees.ts`.** The 1.1 form (`__guarantee?: "owned"`) is still
   read. To combine guarantees on one type, open the file in VS Code and use the lightbulb on a
   marker: "Rewrite the guarantee markers to the 1.2 form".
5. **Optional: try `records/unchecked-key`, a new add-on** (off until listed in `addons`). It
   reports a key cast such as `status as keyof typeof LABELS` used to read a table without a
   check, and its quick fix "Check the key with isKeyOf" writes the helper once and rewrites the
   read. It is an add-on because on real projects many such casts are safe (keys taken from the
   same object, reads with a fallback).
6. **Expect `ownership/resource-not-released`, a new rule** (on in `recommended`). It
   reports a value with the release trait that a function never releases. Without a marker or a
   `facts` line it reads a `Disposable` type (Node's own types are left out) and the ownership
   pack's facts for Firebase `onSnapshot`, RxJS `Observable.subscribe`, Redux and zustand
   `subscribe`. Turn it off with `rules: { "ownership/resource-not-released": "off" }`, or leave a
   function out with its `ignore` option.
7. **Optional: state the new traits.** `Opaque<T, Name>` makes a brand strict, `Release<T>` states
   a result that must be released, `Pending<T, Running>` a state that marks work in progress. Each
   is a line in `src/guarantees.ts` ([guarantees.md](guarantees.md#the-catalog)). A `facts` line
   takes `returns: "release"` or `returns: { release: "<method>" }`.
8. **Expect a note on some pending findings.** When the function also writes other state, the note
   names it and points at one status union. `ownership/state-written-outside-owner`'s fix line now
   lists two ways, the read-only view first.
9. **Clean up the baseline**, if there is one: `npx stateward baseline --prune` drops the entries
   of the removed rule. Entries of a renamed rule match by rule, file and count until
   `npx stateward baseline` writes them again.

## From 1.0 to 1.1

Update `stateward` and every pack you use together (`npm outdated` lists them):

```bash
npm install --save-dev stateward@latest
```

Then:

1. **Remove the three rules that were taken out.** They were right too rarely on real projects,
   because most of what they reported was intended. Delete their add-ons from
   `addons`, and their ids from `rules`, `// stateward-ignore` comments and
   `stateward.rollout.json`:

   | Rule removed                          | Add-on to delete from `addons` |
   | ------------------------------------- | ------------------------------ |
   | `errors/catch-without-intent`         | `errors/catch-intent`          |
   | `records/keyed-maps-out-of-sync`      | `records/keyed-maps`           |
   | `react/flags-allow-impossible-combos` | `react/flag-combos`            |

   If they are left in place, the run stops with a message that names what to remove:

   ```text
   stateward: stateward.config.ts: addons: unknown add-on "react/flag-combos"; add-ons of the loaded plugins: react/effect-race
   ```

   ```text
   stateward: stateward.rollout.json lists "react/flags-allow-impossible-combos", which is not a rule of your packs; remove "react/flags-allow-impossible-combos" from its "enabled" list; the other rules stay on
   ```

   An ignore comment that names one is reported as an error at the comment.

2. **`react/effect-response-race` is now on by default,** as an error in
   `recommended` and `strict`. It checks every effect that calls a loader taking an `AbortSignal`
   (`fetch`, axios, or a project function such as `fetchUser(id, signal)`) and sets state from the
   answer. The effect must abort the request in its cleanup, or check a flag the cleanup sets. The quick fix in VS Code
   writes the three lines. With rollout on, it runs once `stateward next` turns it on, like any
   rule. The add-on `react/effect-race` now only covers loaders that take no signal.
   [How it works](guarantees.md#requests-where-the-latest-answer-wins).

3. **Clean up the baseline**, if there is one. Entries of the removed rules have no effect;
   `npx stateward baseline --prune` drops them, along with the findings fixed since.

### What to expect

- **Fewer findings.** On eleven open-source projects the problems went from 601 to 461, most of
  the difference from the removed rules, with nothing new outside the rules that changed
  ([real-world-results.md](real-world-results.md)).
- **"not checked" for the React rules when React's types are missing.** Install the app's packages
  before `check`, also in CI; `plan` no longer reports those rules as clean.
- **A line about `strictNullChecks`** when a tsconfig has it off.
- **Guarantees, opt-in.** stateward proves a stated guarantee (`RequiredContext`, `Owned`), and
  `npx stateward guarantees` lists them ([guarantees.md](guarantees.md)).

## From a beta to 1.0

An app that used stateward before 1.0, from a clone or a beta branch, needs the following changes.

### In short

1. Switch to the published packages: remove the `file:` or `vendor/stateward` entries from
   `package.json` (and their `resolutions`, `pnpm.overrides` or `overrides`), then
   `npm install --save-dev stateward` and the packs your config imports.
2. Fix the imports in `stateward.config.ts` if they name an old package (below).
3. Replace the old rule, group and add-on ids (below) everywhere they are written: the config,
   `// stateward-ignore` comments and `stateward.rollout.json`.
4. Refresh the baseline, if you have one (below).
5. Install the extension from the Marketplace, and uninstall the `.vsix` build first:
   `code --uninstall-extension stateward.stateward-vscode`. Remove `stateward.serverPath` from your
   VS Code settings if you set it.

An old id still works. stateward reads it as the new one, warns "`old` is now `new`; rename it in …"
(in the config, in a `// stateward-ignore` comment, in `stateward.rollout.json`) and continues.
A rule, group or add-on removed before 1.0 is dropped from the config with a warning. The run stops
only on an id stateward never had ("unknown rule id") and on an import of a removed package, which
fails to load. The warnings go away once you use the ids listed under "now" below.

### From rc.1

- **The catch add-on:** its rule was experimental and was removed in 1.1.0 (see the
  [changelog](../../CHANGELOG.md)). Remove the add-on from `addons`.
- **`errors/narrow-try` is now an add-on**, off by default. To keep it, add it to `addons`:
  `addons: ["errors/narrow-try"]`.

### Removed packages

| Old package | Use now |
| --- | --- |
| `@stateward/plugin-guards` | `unions()` from `@stateward/plugin-unions`, `records()` from `@stateward/plugin-records` |
| `@stateward/plugin-states` | `records()`, `asyncFlow()` from `@stateward/plugin-async`, `react()` from `@stateward/plugin-react` |
| `@stateward/plugin-values` | `ownership()` from `@stateward/plugin-ownership`, `errors()` from `@stateward/plugin-errors` |
| `@stateward/plugin-boundaries` | `ownership()` from `@stateward/plugin-ownership` |
| `@stateward/plugin-machines` | `reducers()` from `@stateward/plugin-reducers` |
| `@stateward/guards` | write `value satisfies never` in the `default` or `else`, or keep your own `assertNever(value: never): never` |
| `@stateward/react-context` | `createContext<User \| undefined>(undefined)` and a hook that throws when the value is `undefined` |
| `@stateward/values`, `@stateward/states` | copy the types you used (`Brand`, `Result`, `RemoteData`) into your project; the rules recognise `Brand` and `Result` by their shape |

Then remove the old package from `package.json`.

### Rule ids

| Old id | Id now |
| --- | --- |
| `guards/no-default-on-union-switch` | `unions/default-hides-cases` |
| `guards/exhaustive-if-chain` | `unions/if-chain-misses-case` |
| `guards/no-weak-discriminant` | `unions/tag-does-not-discriminate` |
| `guards/exhaustive-lookup` | `records/lookup-misses-key` |
| `states/fixed-record` | `records/table-type-too-loose` |
| `guards/no-duplicate-map-key` | `records/duplicate-key` |
| `states/parallel-maps` | removed in 1.1.0 |
| `states/loading-reset` | `async/pending-state-stuck-on-failure` |
| `errors/async-handler-unhandled` | `async/handler-rejection-lost` |
| `errors/exhaustive-catch` | `errors/catch-misses-error` |
| `errors/rethrow-unknown` | `errors/catch-hides-unexpected` |
| `errors/must-handle` | `errors/must-handle-error` |
| `errors/no-swallow` | removed in 1.1.0 |
| `errors/throws-matches-doc` | `errors/throws-doc-mismatch` |
| `errors/finally-may-throw` | `errors/finally-can-throw` |
| `errors/render-throws-without-boundary` | `errors/render-throw-without-boundary` |
| `values/must-use-result` | `errors/result-ignored` |
| `boundaries/one-writer` | `ownership/state-written-outside-owner` |
| `values/brand-owner` | `ownership/brand-built-outside-owner` |
| `states/no-boolean-state-combos` | removed in 1.1.0 |
| `machines/unreachable-state` | `reducers/state-unreachable` |
| `machines/dead-end` | `reducers/state-cannot-leave` |
| `machines/readable-reducer` | `reducers/reducer-not-readable` |
| `react-context/required-provider` | `react-context/provider-missing` |
| `react-context/no-placeholder-default` | `react-context/fake-default-value` |
| `react/stable-dependencies` | `react/dependency-changes-every-render` |
| `react/stable-provider-value` | `react/provider-value-changes-every-render` |
| `react/derived-state-effect` | `react/effect-copies-derived-value` |
| `react/state-copied-from-props` | `react/state-copies-prop` |
| `react/effect-sets-own-dependency` | `react/effect-loops` |
| `react/effect-cleanup` | `react/effect-missing-cleanup` |
| `react/effect-race` | `react/effect-response-race` |
| `react/stale-closure-update` | `react/closure-reads-stale-state` |
| `react/index-key-on-changing-list` | `react/index-key-on-reordered-list` |

### Groups

| Old group | Group now |
| --- | --- |
| `guards/switches` | `unions/cases` |
| `guards/unions` | `unions/cases` |
| `guards/lookups` | `records/keys` |
| `states/records` | `records/keys` |
| `states/flags` | `react/state` |
| `states/async` | `async/failures` |
| `values/brands` | `ownership/owners` |
| `values/results` | `errors/callers` |
| `boundaries/ownership` | `ownership/owners` |
| `machines/graph` | `reducers/graph` |
| `errors/async` | `async/failures` |
| `errors/finally` | `errors/catch` |
| `errors/inference` | `errors/callers` |
| `errors/react` | `errors/render` |
| `react/render-stability` | `react/render` |
| `react/state-updates` | `react/state` |

### Add-ons

| Old add-on | Add-on now |
| --- | --- |
| `states/parallel-maps` | removed in 1.1.0 |
| `errors/swallow` | removed in 1.1.0 |

The add-on `react/effect-race` keeps its name.

### Removed and merged rules

These rules were merged, so that one cause gives one message:

| Old rule | Now part of |
| --- | --- |
| `react/stable-hook-return` | `react/dependency-changes-every-render` |
| `errors/throw-in-hook` | `errors/render-throw-without-boundary` |
| `errors/exhaustive-fallback` | `errors/catch-misses-error` |

The add-on `errors/hook-throws` was removed with `errors/throw-in-hook`;
`errors/render-throw-without-boundary` needs no add-on.

These were removed, because they were rarely right or needed a stateward library:
`guards/stale-narrowing`, `guards/checked-type-predicates`, `guards/prefer-is-one-of`, `guards/no-todo-left`, `guards/dead-variants`, `values/refined-literal`, `values/throws-in-result-function`, `states/async-state-has-failure`, `react/hoist-constant`, `react/memo-defeated`, and the add-ons `guards/is-one-of`, `guards/stale-narrowing`,
`guards/checked-type-predicates` and `react/performance`. Delete them from your config and your
ignore comments.

### Options

- `async/pending-state-stuck-on-failure`: the `flagWords` option is gone. The rule reads any state
  set before an `await` and set again after it, whatever its name. A config that still sets it
  loads, with a warning.
- `react/effect-response-race`: set `stableHooks` on `react/dependency-changes-every-render`
  instead; both rules read it from there. Set on `react/effect-response-race` it still works, with a
  warning.

### Refresh the baseline

`stateward.baseline.json` records each accepted problem by its rule id. Rewrite it with the ids of
1.0 before the upgrade, while the beta still reads the old ones:

1. Run `npx stateward check`. With the accepted problems hidden, nothing new should fail. Fix or
   ignore anything new first; otherwise the next step accepts it.
2. Run `npx stateward baseline`, which writes the file again with the current ids.
3. Commit it, then upgrade.

After an upgrade, `npx stateward check --no-baseline` shows every problem, and
`npx stateward baseline` then accepts them under the new ids.

`stateward.rollout.json` lists rule ids under `enabled`. An old id is read as the new one and a
removed rule is skipped, so the file still loads. Replace the old ids using the table above, or
delete the file and turn the rules on again with `npx stateward next`.
