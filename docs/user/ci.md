# Run it in CI

`stateward check` can run on every pull request and report each finding on the line it is about.
stateward must be in the app's `devDependencies` ([install.md](install.md)).

## GitHub Actions

From your app's folder:

```bash
npx stateward init --ci github
```

It writes `.github/workflows/stateward.yml` (and `stateward.config.ts` if you have none), and never
replaces an existing file. The workflow runs on pull requests and on pushes to the default branch.
It sets up Node (from `engines.node`, `.nvmrc` or `.node-version`, else 22) and your lockfile's
package manager, installs your packages, restores stateward's cache, and runs:

```bash
npx --no stateward check --format github
```

`--format github` prints annotations that GitHub turns into messages on the pull request, with no
plugin or token:

```text
::error file=src/status.ts,line=14,col=7,endLine=14,endColumn=13,title=records/table-type-too-loose::`labels` accepts any string key, so a misspelt or missing key still compiles — use `Partial<Record<string, string>>` for keys from outside; for fixed keys, look keys up as `keyof typeof labels` and use `satisfies`
```

Errors show red, warnings yellow. Baselined and ignored findings are not shown. `npx --no` uses the
stateward your app installed and never downloads one.

In a monorepo, run `init --ci github` in your app's package. The workflow goes at the repository's
root, installs there, and runs stateward in your package (`working-directory: packages/app`).

If another workflow already runs `stateward check`, directly or through a `package.json` script,
`init` says so and writes nothing; `--force` writes it anyway.

## Only the files of a pull request

On an app with a baseline or with findings left in old code, `--changed` reports only the findings
in the files a pull request changes, so the pull request fails only on its own changes:

```bash
npx stateward init --ci github --changed
```

Pull requests then run the line below, and pushes to the default branch still report everything:

```bash
npx --no stateward check --format github --changed origin/${{ github.base_ref }}
```

stateward still checks the whole project, but reports only findings in changed files, or that point
into one. The exit code follows what is reported.

```text
1 error in 3 changed files (12 problems elsewhere not shown, 2.1 s).
```

`--changed` needs the branch's history. Set `fetch-depth: 0` on `actions/checkout`; the generated
workflow does.

## Check the guarantees

If the code states guarantees ([guarantees.md](guarantees.md)), add a step that lists them. It fails
when one is not proven, including by a baselined error, because a guarantee does not hold until that
error is fixed:

```bash
npx --no stateward guarantees
```

## Other CI systems

Install the app's packages first, as the generated workflow does. Without React's types the React
rules cannot run, and `check` reports them as not checked instead of passing them. Then run
`npx --no stateward check`. The default output is plain text for any log, and the exit code fails
the job:

| Code | Meaning                                                                                                   |
| ---- | --------------------------------------------------------------------------------------------------------- |
| 0    | No errors, and no more warnings than `--max-warnings` allows.                                             |
| 1    | At least one error, or more warnings than `--max-warnings`.                                               |
| 2    | stateward could not run (bad command line, broken config, out of memory), or a rule failed. |

`--format json` gives the findings for a script, with `hidden`, `stats` and `unstated` (the places
judged without package calls whose errors no `facts` line states), which is always there, `0`
included.

## Fail on warnings

Warnings do not fail the job by default. To allow none:

```bash
npx --no stateward check --format github --max-warnings 0
```

A number above 0 allows that many.

## Code that already has findings

Accept today's findings once, and commit `stateward.baseline.json`; the job then fails only on new
ones ([Accept what is there today](work-through-findings.md#accept-what-is-there-today)).

```bash
npx stateward baseline
```

## The cache

stateward caches the findings of each file and on the next run checks only the files that changed.
The cache is in `node_modules/.cache/stateward`, or `STATEWARD_CACHE_DIR` when set. A project with no
`node_modules` uses a folder named after its path in your user cache folder (`~/.cache/stateward/results`
on Linux, `~/Library/Caches/stateward/results` on macOS, `%LOCALAPPDATA%\stateward\results` on
Windows), or `.stateward-cache` in the project when there is none. `check --verbose` says which.
The generated workflow saves `node_modules/.cache/stateward` under a key made from your lockfile,
config and stateward version.

When it saves, the results cache keeps only the results that one of the last three runs used.
Configs that differ (other packs, rules or options) use different results, so a config that has
not run in the last three runs on the project starts without cached results. To keep several
configs cached, give each its own `STATEWARD_CACHE_DIR`.

The results cache keeps under 200 MB (`STATEWARD_CACHE_MAX_MB`), dropping what was used longest
ago. A package is known by its types, the packs' model and your `facts`; its code is not read, so
nothing is cached about packages outside the project. A folder `~/.cache/stateward/packages` left
by an earlier version can be deleted.

```bash
npx stateward cache stats
```

`stateward cache clean` empties it. `check --no-cache` ignores the results cache for one run.

## Big projects

stateward raises Node's memory limit itself, to 4 GB or three quarters of the machine's memory if
that is less. If it still runs out, it says so and exits with 2. To give it more:

```bash
npx --no stateward check --format github --max-memory 6144
```

Or set `maxMemory: 6144` in the config. Keep it below the machine's memory. `--max-memory` wins over
`NODE_OPTIONS`, which wins over the config; `STATEWARD_NO_RESPAWN=1` keeps Node's own limit.

## Why is it slow?

`check --timing` prints where the time went after the summary:

```text
Timing (the check took 24,213 ms; peak memory 1840.5 MB):
  building programs        2,950 ms   12.2%  parsing and binding
  type checking           11,240 ms   46.4%  the first answer to each type question, shared by every rule
  rules                    8,590 ms   35.5%  their own work
    in type questions      1,170 ms    4.8%  asked again, answered from what was checked
  ...
       time  share       type  allocated  rule
   1,104 ms   4.6%     310 ms   410.2 MB  errors/catch-misses-error (summarize 820 ms, check 284 ms); 513 files
```

- **type checking** is the work TypeScript does the first time a rule asks about a node or a
  symbol. Every rule after it reuses that work, so it is shown once, not in the line of the rule
  that happened to ask first.
- Each rule's **time** is its own work: its code, and the type questions it asks that were asked
  before (**type**). The **type** column is the measured time of those repeated questions, not an
  estimate of what TypeScript reuses. Turning a rule off saves its line, and part of the type
  checking only when no other rule asks the same questions.
- **allocated** is memory allocated while the rule ran, mostly freed again. **peak memory** is the
  most the process held.

The first run after copying or cloning a project can be much slower in building programs: the
operating system reads its files from disk for the first time. Compare timings on a second run.

A large share in building programs means many files; check `include` and `exclude`. A rule with a
large time and a small **type** is slow in its own code; please
[report it](https://github.com/khoing1111/ts-stateward/issues) with this output.
