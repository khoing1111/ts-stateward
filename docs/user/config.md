# The config file

No rule is on by default. Adding a pack to `plugins` only makes its rules available; a `preset`, a
group or a rule by name turns them on. `stateward init` writes `preset: "recommended"`;
remove it to choose rules one by one.

`stateward.config.ts` (or `.mts`, `.js`, `.mjs`) sits in your project's folder. stateward uses the
nearest one in the folder you run it in or above, up to the repository's root; `--config <file>`
names another. With `defineConfig`, the editor completes every key, rule id and option.

```ts
import { defineConfig, defaults } from "stateward";
import { records } from "@stateward/plugin-records";

export default defineConfig({
  plugins: [records()],
  preset: "recommended",
  exclude: [...defaults.exclude, "src/generated/**"],
  overrides: [{ files: ["src/legacy/**"], rules: { "records/lookup-misses-key": "off" } }],
});
```

A mistake in the file stops `stateward` with a message that names the key and says what is allowed.

## Every key

| Key           | Default                                      | What it does                                      |
| ------------- | -------------------------------------------- | ------------------------------------------------- |
| `plugins`     | none                                         | the packs and your own rules (required)           |
| `preset`      | none: no rule is on                          | turns on the packs' rules, at a strictness level  |
| `addons`      | `[]`                                         | extra rule sets a pack offers by name             |
| `conventions` | `false`                                      | turns on the checks of team conventions           |
| `rules`       | from the preset                              | one rule's severity and options                   |
| `groups`      | from the preset                              | a severity for all rules of a group               |
| `unknowns`    | `"info"`                                     | how places stateward could not check are reported |
| `overrides`   | `[]`                                         | other settings for some folders or files          |
| `extends`     | `[]`                                         | shared configs to start from                      |
| `tsconfig`    | `"tsconfig.json"`                            | the TypeScript projects to check                  |
| `include`     | `**/*.ts`, `**/*.tsx`                        | files to check                                    |
| `exclude`     | tests, test helpers, stories, `node_modules` | files to skip                                     |
| `platform`    | `[]`                                         | runtime type packages to read as the platform     |
| `ignores`     | reason required, unused ignore a warning     | how strict `stateward-ignore` comments are        |
| `rollout`     | `false`                                      | run only the rules `stateward next` turned on     |
| `facts`       | `{}`                                         | what library functions and classes do             |
| `maxMemory`   | 4096, or 3/4 of the machine's memory         | the memory (MB) the command may use               |
| `slices`      | `"auto"`                                     | when a project's type checker is renewed          |
| `restarts`    | 4                                            | how many more processes after running out of memory |

### plugins

The packs you use, each a function call. Each pack is its own package; install only these.

```ts
plugins: [unions(), records()],
```

A rule that is off is never loaded, so it costs no start-up time or memory. Each pack's page lists
its rules: [unions](../packs/unions.md), [records](../packs/records.md), [async](../packs/async.md),
[errors](../packs/errors.md), [ownership](../packs/ownership.md),
[reducers](../packs/reducers.md), [react-context](../packs/react-context.md),
[react](../packs/react.md).

### preset

Turns on the rules of every pack in `plugins`. `"recommended"` reports what a rule can only
suspect as info; `"strict"` makes those errors. Without a preset no rule is on, and `check` says so.

Start an existing app on `recommended`. `strict` suits new code, or a part with a clear boundary
such as a package or a payments folder. Set it there with [`overrides`](#overrides).

```ts
preset: "strict",
```

### addons

Rules a pack keeps off unless they are listed here, named `<pack>/<add-on>`. The rule's page names its add-on.
An add-on is either a guess that is right too rarely to be on by default, or a check that fits only
some apps. An unknown name stops the run and lists the valid ones, a name a release removed
included.

```ts
addons: ["react/effect-race"],
```

### conventions

`true` turns on the checks of team conventions in every loaded pack. A convention check reports
what a team may require, not a fact about the code: a
stable key on a list that changes order. No preset turns them on.

```ts
conventions: true,
```

It turns on two things:

- every convention rule, named `<pack>/convention/<rule>`, at its own severity. The rule tables
  mark them "Convention", such as [react/convention/index-key-on-reordered-list](../rules/react/convention/index-key-on-reordered-list.md);
- every option a rule page marks as a team convention, such as `hiddenCases` of
  [unions/non-exhaustive-switch](../rules/unions/non-exhaustive-switch.md): a `default` that handles
  cases no `case` names.

A convention rule that reads only what the project states, such as
[nestjs/convention/unauthenticated-route](../rules/nestjs/convention/unauthenticated-route.md), needs
no switch: it is on, and reports nothing until the project states what it checks.

Without it, a convention rule is still turned on alone by its id under `rules`
(`"react/convention/index-key-on-reordered-list": "error"`), and an option by its value. A group's
severity does not turn on a convention rule unless `conventions` is `true`.

### rules

One rule's severity (`"error"`, `"warning"`, `"info"` or `"off"`), with its options if it has any.

```ts
rules: {
  "records/lookup-misses-key": "warning",
  "team/max-union-members": ["warning", { max: 12 }],
},
```

Each rule's page lists its options. In lists of names, `*` matches any characters, as in
`"use*Query"`. A rule that reports several kinds of finding takes a severity per kind, named on its
page:

```ts
"errors/throws-doc-mismatch": ["error", { severities: { extra: "warning" } }],
```

### groups

A severity for all rules of a group (the headings in `stateward plan`). A rule in `rules` wins over
its group.

```ts
groups: { "unions/cases": "warning" },
```

### overrides

Other settings for some files. Each entry has `files` (globs, from the config's folder) and any of
`rules`, `groups`, `preset` and `addons`. In an override, `rules` takes a severity only; set a
rule's options once, in the top-level `rules`.

```ts
overrides: [
  { files: ["src/legacy/**"], rules: { "records/lookup-misses-key": "off" } },
  { files: ["src/payments/**"], preset: "strict" },
],
```

A rule's severity in a file comes from the config's `preset`, `addons`, `groups`, then `rules`; then
from each matching entry in order, the same way, the later winning. A `preset` or `addons` in an
entry only changes a rule's default: a severity you set for the rule or its group stays.

Rules that look at the whole project, such as whether a context is provided anywhere, still read
every file, and report only in files where they are on. `plan` and `coverage` count the same way.

### extends

Start from a shared config, which is a package that exports `defineConfig({ ... })`.

```ts
import team from "@acme/stateward-config";

export default defineConfig({
  extends: [team],
  rules: { "records/lookup-misses-key": "off" },
});
```

Configs merge in order, and the local file wins:

- `plugins` are joined by name; one name from two different packages is an error.
- `rules`, `groups` and `facts` merge key by key; `addons` are joined; `ignores` merge option by
  option.
- A severity alone keeps the shared options: `["error", { maxHidden: 10 }]` there and `"warning"`
  here give `["warning", { maxHidden: 10 }]`. Options replace the shared options object whole.
- The shared `overrides` come first, so yours win. Their globs are read from your config's folder.
- `tsconfig`, `include`, `exclude`, `platform`, `preset` and `rollout` take the last value set.

### tsconfig

The TypeScript project to check, or a list (globs from the config's folder). Each is checked with
its own compiler options, and its `references` are followed. A file in two projects is checked once.

```ts
tsconfig: ["packages/*/tsconfig.json", "apps/web/tsconfig.json"],
```

### include and exclude

Which files of those projects to check, and which to skip. What the tsconfig excludes is skipped
too. The default `exclude` skips `**/*.test.*`, `**/*.spec.*`, `**/*.e2e-spec.*`,
`**/*.integration-spec.*`, `**/*.testing.*`, `**/*.stories.*`, `**/*.story.*`, `**/__tests__/**`,
`**/e2e/**`, `**/__scenarios__/**`, `**/__fixtures__/**`, `**/__mocks__/**` and
`**/node_modules/**`. A pack can add test files its library names in its own way, while the config
loads it; none of the packs does yet.

The test files your test runner names are skipped too. stateward reads them from the config of
each tsconfig's folder and the stateward config's folder: Jest's `testMatch` and `testRegex` (in
`jest.config.*` or the `jest` key of `package.json`) and Vitest's `test.include` (in
`vitest.config.*` or `vite.config.*`). A `package.json` script that runs `jest` or `vitest` (also
through `yarn`, `npx` or `pnpm exec`) with `--config <file>` or `-c <file>` names one more config,
relative to the folder of that `package.json`: `"test:db": "jest --config ./test/jest-db.json"`.
A config file that is code is read where its values are written as literals, or `const` names
holding them. When it computes them, its tests are checked as code, and `stateward coverage` says
"test files not read from `jest.config.ts`"; add their pattern to `exclude`. A script's config that
is missing, or written with a shell variable, is named the same way.

Setting `exclude` replaces the list. Keep it with `defaults.exclude` (`defaults.include` too), and
the packs' patterns and the test runner's files are still skipped:

```ts
exclude: [...defaults.exclude, "src/generated/**"],
```

A list without every entry of `defaults.exclude` is the whole list: no pack adds to it.

### platform

The packages whose types are the runtime itself, besides TypeScript's own lib and Node's types
(`@types/node`), which are always the platform. What they declare is read as the platform's own:
`setTimeout` or `Promise` from them runs the function it is given, as Node's does, and a rule that
trusts the platform's functions trusts theirs. Add the types of another runtime:

```ts
platform: ["bun-types"], // or "@cloudflare/workers-types", "@types/deno"
```

A global that a package outside `platform` declares (a `setInterval` in its `declare global`) is not
the platform's: a timer rule shows the call as "not checked" and names the package to add.

### ignores

How strict `// stateward-ignore` comments are
([Ignore one case](work-through-findings.md#ignore-one-case)).

```ts
ignores: { requireReason: true, reportUnused: "warning" },
```

- `requireReason` (default `true`): a comment without a reason is a warning.
- `reportUnused` (default `"warning"`): the level (`"error"`, `"warning"` or `"off"`) for a
  comment that no longer covers a finding.

### rollout

Run only the rules in `stateward.rollout.json`, which `stateward next` fills
([Work through the findings](work-through-findings.md)).

```ts
rollout: true,
```

### unknowns

Where a rule cannot decide, it reports a "place not checked" instead of passing the code.

- `"info"` (default): `check` counts them in one line and lists them with `--verbose`.
  `--format github` annotates them as notices only with `--verbose`; `--format json` always has
  them. The editor shows them as faint hints.
- `"warning"`: listed as warnings everywhere, and counted by `--max-warnings`.
- `"off"`: not listed. The summary still counts them.

A file stateward could not read at all (`stateward/syntax`, `stateward/imports`) is always listed.

### maxMemory

The memory in MB the command may use, for a large project that runs out. The check plans for it:
when one TypeScript type checker for every file would not fit, it checks the files in groups, each
with a new checker, with the same findings. `--max-memory` wins over it; the VS Code extension does
not read it. See [Big projects](ci.md#big-projects).

```ts
maxMemory: 6144,
```

### slices

When a project's type checker is replaced by a new one, which frees what the old one computed:
`"auto"` (the memory plan's groups, and the live heap at 70% of its limit), `"one"` (never: the
fastest, the most memory), `{ files: 500 }` (every 500 files) or `{ heapShare: 0.6 }` (when the heap
holds that share, 0.5 to 0.9, of its limit). The findings are the same. `--slices` and
`STATEWARD_SLICES` win over it (flag, then environment variable, then config, then the default); every command that runs the
check reads it, and the VS Code extension does not.

```ts
slices: { heapShare: 0.6 },
```

### restarts

How many more processes `check` may start after one runs out of memory, from 0 (stop at the first)
to 9. A restart only happens while the process before saved more files than the one before it.
`--restarts` and `STATEWARD_RESTARTS` win over it (flag, then environment variable, then config,
then 4). See [Big projects](ci.md#big-projects).

```ts
restarts: 2,
```

### facts

What a library function throws or rejects with, and the other behaviours below. A package is known
by its types, the packs' model of it and your `facts`; its code and its doc comments are not read.
The errors pack uses `facts` to tell whether a `catch` is complete; `stateward deps` lists the calls
still unknown. The members below an export whose type is a deferred conditional or indexed-access
type cannot be named: TypeScript derives their names from the type's constraint, which can run a
check out of memory.

```ts
facts: { axios: { get: { throws: ["AxiosError"] } } },
```

Each key is a name as you would write it from the module: an export (`get`, `default`), then its
members (`Observable.subscribe`, `Repository.find`). The type checker resolves the module as your
project's imports of it resolve, to every file they reach (a package with `index.d.ts` and
`index.d.cts` gives both), and the name to a declaration; a module whose value is itself a function
(`export =`) is named by `default`; a call that resolves to the
same declaration has the line, whatever name or import form it is made through. So
`"path": { join: … }` and `"node:path": { join: … }` name the same function, and so does a
module path of a package that re-exports it (`"@acme/nest-kit/lib/catch/axios-error.catch"`).
Each takes:

| Fact | Says | Read by |
| --- | --- | --- |
| `throws: ["AxiosError"]` | the classes the call throws synchronously, before it returns | the errors pack |
| `rejects: ["AxiosError"]` | the classes the promise it returns rejects with; `[]`: it never fails | the errors and async packs |
| `returns: "release"` or `returns: { release: "unsubscribe" }` | what it returns must be released: call it, or call that method | `react/effect-missing-cleanup` |
| `neverRejects: true` | its promise only resolves, for a function or a promise property | `async/pending-state-stuck-on-failure` |
| `cleanup: { argument: 0 }` | the function given as that argument runs, and what it returns is called later as its cleanup (React's `useEffect`) | `react/effect-missing-cleanup` |
| `catches: ["package:axios#AxiosError"]` | for a NestJS exception filter class of the package: the error classes it catches; `["*"]`: every error | `nestjs/error-becomes-500` |
| `authenticates: true` | for a NestJS guard of the package, `AuthGuard` of `@nestjs/passport` included: whether it authenticates the request (`false`: it does not). The only way a guard of a package counts | `nestjs/convention/unauthenticated-route` and the NestJS guarantees |
| `extends: "TypeORMError"` | for an error class of the package: the class it extends, as the package exports it or a platform error (`Error`), so its parents can be followed. Needed only when the package's declarations do not say it: a class the package root exports is followed through its `.d.ts` | the errors pack, `nestjs/error-becomes-500` |
| `inheritedFacts: false` | for a class of the package: a method it inherits does not do what the facts of the declaring class say, so a call on it, or on a class that extends it, reads only its own lines (`MongoRepository.save`) | the errors pack |

`throws` and `rejects` are strict. A call whose value is a promise is settled by `rejects`, and any
other call by `throws`; a line of the other kind leaves the call not stated. A `rejects` line for a
function whose every declared signature returns a type that cannot be a promise (not a type
parameter, `any` or `unknown`) is a warning that says to use `throws`; a `throws` line is never
one, since a function can throw before it returns. A line for a whole class applies each kind only
to the methods it fits, so a class with both kinds of methods takes both:
`"Repository.*": { throws: [], rejects: ["QueryFailedError"] }`.

A key names one function, a whole class, or a whole package:

| Key | Applies to |
| --- | --- |
| `"Repository.find"` | that function or property |
| `"Repository.*"` | every method and property of the class; one it inherits, when it is called on a value of the class |
| `"*"` | every function the module exports, and the methods its own package declares on the classes it exports |

```ts
facts: {
  typeorm: {
    "@versions": "0.3.17",
    "Repository.*": { rejects: ["QueryFailedError"] },
    "Repository.create": { throws: [] },
  },
},
```

The most specific line wins: a function's line, then its class's, then its package's. The line
that wins replaces the others whole; they are not merged. Above, `create` throws nothing, and every
other method of `Repository` rejects with `QueryFailedError`. A class line states an inherited
method only on a value of that class or a subclass: `"MongoRepository.*"` states `find` called on a
`MongoRepository`, and leaves `find` called on a plain `Repository` to `Repository`'s lines. A
package line never states a method its classes inherit from another package (`on` of a class
that extends `EventEmitter`); name it with a key of its own (`"Wrap.on"`).
`catches`, `authenticates`, `extends` and `inheritedFacts` state what one class does, so a
`"*"` or `"Class.*"` key cannot hold them, and the config error says so. A `"Class.*"` whose class
the module does not have is a warning with the closest name it has.

A NestJS class is named by its exported name, under its package:

```ts
facts: {
  "@acme/nest-kit": {
    AxiosErrorExceptionFilter: { catches: ["package:axios#AxiosError"] },
    JwtGuard: { authenticates: true },
  },
},
```

`catches` names classes as `errors/throws` does: `package:<package>#<Class>`, or a bare name, which
is a class of the same package or a platform error (`Error`, `TypeError`). An unknown fact or a
value of the wrong type is a config error that names the entry and its line in the config file.

`check`, `deps` and `coverage` resolve each line in the project's types. A name its module does
not have is a warning with the closest name it has: "`ioredis` has no function `Redis.hget`; did
you mean `RedisCommander.hget`?". A member's own name alone is not a name from the module
(`hget` is `RedisCommander.hget`), and neither is a name only another module of the package
exports. A module the project's types do not load (not installed, or not imported by any file)
makes its lines "not checked: … the project's types do not load `<module>`".

A "not checked" hint for a package call gives the line to add, named as the file imports the
function: pasted into `facts` as it is, it applies to that call and every other call of the same
function. A deep import keeps its path (`"@acme/kit/lib/audit"`). A project file that re-exports a
package is followed to the package. A global (`Buffer`) is named from a module of its package that
exports it. The line states `rejects` for a function that returns a promise and `throws` for any
other function or a constructor. A call no module names gets no line, and the hint says why: no name from the
module the call is imported from reaches its declaration, or, for a global, no module of its
package names it. A call through a value typed `any` (an untyped `require`) gets a hint to import
the module with `import`, so its types load.

#### Writing the lines

stateward does not choose what a package throws; you state it. Three ways write the line for you,
each with `"@versions"` set to the version the project runs:

- **In the editor**, a "not checked" finding about a package call offers two quick fixes: "state
  that `Repository.save` rejects with nothing" writes `rejects: []`, and "state what
  `Repository.save` rejects with…" writes `rejects: ["ErrorClass"]` for you to replace. "Fix all"
  never applies them.
- **`stateward check --fix`** in a terminal lists the same choices, numbered, and writes the ones
  you type. Without a terminal, and with `--dry-run`, it writes none and says how many calls need a
  line.
- **`stateward coverage --facts`** lists every package function and class whose calls are not
  checked for want of a line, the ones that decide the most findings first, and ends with a block
  to paste. Each call a finding depends on counts, not only the one its message names. Calls no
  module names are listed in their own section, with the reason, and get no line. `--format json`
  gives the same data.

The line goes into the config's `facts`, which is created if needed. A config whose `facts` is
computed (a spread, a function call, a value imported from elsewhere) gets no quick fix: the hint
still gives the line to add by hand. A line that still names `ErrorClass` is a config warning until
you replace it with a class, or with `[]` when the call throws none.

On a NestJS project with TypeORM 0.3.17 and no `facts`, `stateward coverage --facts` prints:

```text
Package calls not checked for want of a `facts` line, by the findings each line decides:

typeorm 0.3.17: 6 findings not checked
  Repository.*  6
    Repository.delete  2
    Repository.findBy  1
    Repository.findOneBy  1
    Repository.findOneByOrFail  1
    Repository.remove  1
    Repository.save  1
  ILike  1
  In  1
  Not  1

Paste into the config's `facts`, then replace each `ErrorClass` with the class the call throws, or the list with `[]` when it throws none:

facts: {
  "typeorm": {
    "@versions": "0.3.17",
    "Repository.*": { rejects: ["ErrorClass"] }, // the class it rejects with, or []: none; decides 6
    ILike: { throws: ["ErrorClass"] }, // the class it throws, or []: none; decides 1
    In: { throws: ["ErrorClass"] }, // the class it throws, or []: none; decides 1
    Not: { throws: ["ErrorClass"] }, // the class it throws, or []: none; decides 1
  },
},
```

`Repository.*` covers the six methods the routes call, so one line decides six findings. Replace
`["ErrorClass"]` with what you know of each: for example `rejects: ["QueryFailedError"]` for
`Repository.*`, a function line such as `"Repository.findOneByOrFail": { rejects:
["QueryFailedError", "EntityNotFoundError"] }` where one method differs (it replaces the class's line
for that method), and `throws: []` for `ILike`, `In` and `Not`, which build query options.

An `await` of a promise stated `neverRejects` is not a way out of the function: a release or a
reset after it runs. stateward ships no `neverRejects` line: RTK Query 2.5 does not export the
type that declares `cacheEntryRemoved`, and a key names only what a module exports.

The packs ship facts for the libraries they know, in the same shape; a config line for the same
function wins. The React pack says React's hooks throw nothing (`throws: []`; `use()` is left out)
and that `useEffect`, `useLayoutEffect` and `useInsertionEffect` call the cleanup their function
returns (`cleanup`), and what Firebase `onSnapshot`, RxJS `Observable.subscribe`, Redux and zustand
`subscribe` return (`returns`). Without the React pack, the errors pack reads a hook as a package call it
cannot see ("unknown"), and a release only in an effect's cleanup is "not checked".

Beyond these lines, the NestJS pack knows its libraries in two ways. A behaviour taken from a
documentation page (what `ParseIntPipe` gives, that Passport's guard sets `request.user`) carries
the range of versions whose documentation states it; a project outside the range gets "not
checked". The names of a package's exports (`@Get`, `@Param`, `ValidationPipe`) are matched by
their declaration in the package's types, which are their own contract for each version, so they
carry no range.

No pack ships what TypeORM's methods throw or reject with. A project states the ones it relies
on, for the TypeORM version it checked them on; the "not checked" hint of a TypeORM call gives
the line to add:

```ts
facts: {
  typeorm: {
    "@versions": "0.3.17",
    "Repository.save": { rejects: ["QueryFailedError"] },
    "Repository.findOneByOrFail": { rejects: ["QueryFailedError", "EntityNotFoundError"] },
  },
},
```

`"@versions"` is the semver range of the package's versions the lines were stated for
(`"0.3.17"`, `"^3.2.0"`, `">=0.3.17 <=1.1.2"`). In a project that runs a version outside it, or
whose version is not known, the package's lines are not applied: a call they name is "not
checked: the facts stated for `typeorm` are for `0.3.17`; the project has `0.3.20`", and `check`
warns once: "the facts stated for `typeorm` are for `0.3.17`; the project has `0.3.20`; they are
not applied". An installed copy that package.json does not ask for makes the version not known:
"the installed copy of typeorm (0.3.20) is not the version package.json asks for (0.3.17), so the
project's version is not known". The version is read from the installed copy, else the lockfile, else the range in
package.json. Lines without `"@versions"` apply to every version. Every rule that reads `facts`
says "not checked" for a call a left-out line names, then reads it as it would with no line.

A pack's shipped lines can carry the versions they were verified on in the same way
(`Plugin.factsVerified`); a project that runs another version gets "not checked: stateward's facts
for `<package>` were verified on …" and states the facts in its own config.

## Monorepos

**One config at the root** suits packages with the same settings, and lets rules that look across
packages (who provides a context, who writes a record) see them all.

```ts
// stateward.config.ts, at the repository's root
export default defineConfig({
  tsconfig: ["packages/*/tsconfig.json"],
  plugins: [records(), reactContext()],
  preset: "strict",
  overrides: [{ files: ["packages/legacy/**"], preset: "recommended" }],
});
```

`check` at the root, or in any package below it, checks every package. If the root
`tsconfig.json` already `references` them all, leave `tsconfig` out.

**One config per package** suits packages that need different packs or belong to different teams.
Run `check` in each (`pnpm -r exec stateward check`, or `--cwd packages/web`); a rule then sees
only its own package. Share settings with `extends`.

You can mix the two. `check --verbose` prints the config and each project with its number of files.
In VS Code each file is checked with the nearest config above it.

## Files beside the config

stateward writes `stateward.rollout.json` and `stateward.baseline.json`. Commit them, and do not
edit them by hand.
