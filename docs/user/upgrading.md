# Upgrading

The changes an app needs when it moves to a newer stateward. For a new install, see
[quick-start.md](quick-start.md).

## To 2.0

The ids and forms from before 1.3 are no longer read. Nothing is rewritten for you any more, and
nothing warns: each is an error or is ignored, as if it had never existed.

- **Old rule ids** (a renamed rule, or a rule a release removed) are unknown rule ids: in `rules`,
  `overrides` and `addons` the run stops with "unknown rule id" and lists the rules of the loaded packs;
  `explain` and `check --rule` say "unknown rule"; an ignore comment is an error ("is not a
  stateward rule"); `stateward.rollout.json` stops with "lists … which is not a rule of your
  packs". Replace or delete each one. A baseline entry of an old id matches nothing; `npx stateward
  baseline --prune` drops it.
- **A baseline written before 1.2** (version 1, or entries marked `"legacy"`) is not read: `check`
  stops and says to delete the file and run `npx stateward baseline`, which writes it again.
- **The 1.1 marker form** (`{ readonly __guarantee?: "owned" }`) states nothing. Write one property
  per trait: `{ readonly "__guarantee:owned"?: true }`. The lightbulb that rewrote the form is gone.
- **`returns` keys and the `reads` fact** that 1.2 and 1.3.0 read (`opens`, `closedBy`,
  `consequence`, `openState`, `held`; `reads`) are unknown keys: the config stops and names them.
  Delete them.
- **`Plugin.renamed` and `Plugin.removed`** are gone from the plugin contract. A pack that sets
  them fails to compile.

- **Seven rules and one package are removed.** Fewer than 86% of their findings on real projects
  were right (the figure is the share of checked findings that were right), and they are not
  maintained any more. Delete them from `rules`, `addons`, ignore comments and
  `stateward.rollout.json`: they are unknown rule ids now.

  | Removed rule                       | Right on real projects |
  | ---------------------------------- | ---------------------- |
  | `errors/result-unchecked`          | 0% (0 of 5)            |
  | `errors/catch-hides-unexpected`    | 57% (4 of 7)           |
  | `nestjs/validator-type-mismatch`   | 67% (10 of 15)         |
  | `typeorm/unstable-page-order`      | 27% (4 of 15)          |
  | `typeorm/where-condition-dropped`  | 40% (2 of 5)           |
  | `node/abort-signal-not-passed`     | 20% (2 of 10)          |
  | `node/external-data-not-validated` | 60% (9 of 15)          |

  The package `@stateward/plugin-node` had only the last two rules and is removed: uninstall it,
  remove `node()` from `plugins` and `node` from `--packs`. The `closedSets` option of
  `nestjs/validator-type-mismatch` goes with its rule.

If your config, ignore comments, rollout file, baseline or `src/guarantees.ts` still have a
renamed id or an old form, upgrade to 1.3.1 first: its warnings name each one, and `npx stateward
check --fix` renames the ids in the config. Then upgrade. 1.3.1 does not warn about the seven
removed rules: search for their ids. An ignore comment that names one suggests the closest rule
id; delete the comment instead, since that rule checks something else.

The new rule `react/convention/combine-states-to-eliminate-invalid-state` is a convention: a config
with `conventions: true` turns it on. Turn it off with its id set to `"off"` under `rules`.

## From 1.3.0 to 1.3.1

Nothing to change in your config or code. The results cache has a new format, so the first run
after upgrading is cold: it checks every file again, and the runs after it reuse the results.

## From 1.2 to 1.3

Update `stateward` and every pack together (`npm install --save-dev stateward@1.3.0` and the same
version for each pack). Then:

1. **Two rules are removed:** `errors/narrow-try` (an add-on) and `ownership/resource-not-released`.
   Whether a `try` is too wide, or a value is released, depends on intent or on code stateward does
   not own, so neither could be checked reliably. Delete them from your config, `addons`, ignore
   comments and `stateward.rollout.json`.
2. **`Release<T>` is no longer a guarantee.** `stateward guarantees` does not list it and nothing
   reads the marker: delete it from `src/guarantees.ts`. A `facts` line with `returns: "release"` or
   `returns: { release: "<method>" }` stays, and `react/effect-missing-cleanup` reads it.
3. **Some rules are off by default.** Fewer than 86% of their findings on real projects were
   right, so `recommended` and `strict` no longer turn them on. To keep one on, list it in `addons`
   or set it in `rules`. Later releases removed these rules (see the first section above).
4. **Team conventions are off until you turn them on.**
   - `react/index-key-on-reordered-list` is now `react/convention/index-key-on-reordered-list`.
     Rename it in `rules`, ignore comments and `stateward.rollout.json`. The rule is off in every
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
   - **`reads` is not a fact.** Delete it.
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
    the removed rules.

## From 1.1 to 1.2

Update `stateward` and every pack together (`npm install --save-dev stateward@1.2.0` and the same
version for each pack). Then:

1. **Rename four rules.** In `rules`, `overrides`, `// stateward-ignore` comments and
   `stateward.rollout.json`:

   | Old id                                      | New id                                              |
   | ------------------------------------------- | --------------------------------------------------- |
   | `unions/default-hides-cases`                | `unions/non-exhaustive-switch`                      |
   | `unions/tag-does-not-discriminate`          | `unions/ambiguous-discriminant`                     |
   | `records/table-type-too-loose`              | `records/ambiguous-table`                           |
   | `react/provider-value-changes-every-render` | `react-context/provider-value-changes-every-render` |

   The last rule moved to the react-context pack: load `reactContext()` to set it.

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
4. **Rewrite `src/guarantees.ts`.** Write each marker in the form with one property per trait
   (`{ readonly "__guarantee:owned"?: true }`), so traits combine on one type.
5. **Optional: try `records/unchecked-key`, a new add-on** (off until listed in `addons`). It
   reports a key cast such as `status as keyof typeof LABELS` used to read a table without a
   check, and its quick fix "Check the key with isKeyOf" writes the helper once and rewrites the
   read. It is an add-on because on real projects many such casts are safe (keys taken from the
   same object, reads with a fallback).
6. **Optional: state the new traits.** `Opaque<T, Name>` makes a brand strict, `Release<T>` states
   a result that must be released, `Pending<T, Running>` a state that marks work in progress. Each
   is a line in `src/guarantees.ts` ([guarantees.md](guarantees.md#the-catalog)). A `facts` line
   takes `returns: "release"` or `returns: { release: "<method>" }`.
7. **Expect a note on some pending findings.** When the function also writes other state, the note
   names it and points at one status union. `ownership/state-written-outside-owner`'s fix line now
   lists two ways, the read-only view first.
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
