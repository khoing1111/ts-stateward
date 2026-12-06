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
::error file=src/status.ts,line=14,col=7,endLine=14,endColumn=13,title=records/ambiguous-table::`labels` accepts any string key, so a misspelt or missing key still compiles — use `Partial<Record<string, string>>` for keys from outside; for fixed keys, look keys up as `keyof typeof labels` and use `satisfies`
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
ago. The results of the last run are always kept whole: when they alone take more than the limit,
the run says so once, with their size, and the next run still checks no unchanged file. A package is known by its types, the packs' model and your `facts`; its code is not read, so
nothing is cached about packages outside the project. A folder `~/.cache/stateward/packages` left
by an earlier version can be deleted.

```bash
npx stateward cache stats
```

`stateward cache clean` empties it. `check --no-cache` ignores the results cache for one run.

## Big projects

stateward raises Node's memory limit itself, to 4 GB or three quarters of the machine's memory (or
of a container's memory limit) if that is less. `--max-memory <MB>` or `maxMemory` in the config sets
it; keep it below the machine's memory. `--max-memory` wins over `NODE_OPTIONS`, which wins over
the config; `STATEWARD_NO_RESPAWN=1` keeps Node's own limit.

Two settings decide what happens when a project needs more memory than the limit. Both give the
same findings whatever they are set to. Each can be given as a flag, as an environment variable
(for a CI system where the command is hard to edit) or in the config. Precedence: flag, then
environment variable, then config, then the default.

| Setting  | Flag                                          | Environment variable | Config                                                        | Default |
| -------- | --------------------------------------------- | -------------------- | ------------------------------------------------------------- | ------- |
| slices   | `--slices auto\|one\|files:<n>\|heap:<share>` | `STATEWARD_SLICES`   | `slices: "auto"`, `"one"`, `{ files: n }`, `{ heapShare: s }` | `auto`  |
| restarts | `--restarts <0-9>`                            | `STATEWARD_RESTARTS` | `restarts: n`                                                 | 4       |

They apply to every command that runs the check: `check`, `baseline`, `plan`, `next`, `coverage`,
`deps`, `guarantees` and the reports a pack adds.

`slices` says when a project's TypeScript type checker is replaced by a new one, which frees what
the old one computed (more replacements use less memory and take longer):

- `auto`: after the groups of files the memory plan asks for (see below), and whenever the heap
  holds 70% of the process's heap limit, the checker has added at least 15% of the limit since its
  first file, and it has checked at least 50 files of that project. The heap is read after a full
  garbage collection before a checker is renewed, so garbage that is about to go does not count.
- `one`: one checker per project, never replaced. The fastest where the machine has room.
- `files:<n>`: a new checker every `n` files of a project. The same groups on every machine.
- `heap:<share>`: only the heap rule, at a share of the heap limit from 0.5 to 0.9 (it also
  needs the 15% growth and the 50 files).

`restarts` is how many more processes the check may start after one runs out of memory. The check
saves each file's results as it finishes them, and each new process starts from those. A process
is started again only while the one before saved more files than the one before it; one that saves
no new file ends the run. When it ends, stateward says so, keeps what was saved for the next run,
and exits with 2. `--restarts 0` stops at the first time it runs out, for a pipeline that should
fail fast. With `--no-cache` nothing is saved, so each start checks every file again.

| The machine or job                       | Use                                              |
| ---------------------------------------- | ------------------------------------------------ |
| A machine with room for the project      | The defaults, or `--slices one` to be fastest    |
| A small runner or a container            | The defaults, or `--slices heap:0.6`             |
| The same groups on every machine         | `--slices files:500` (any `n`)                   |
| A pipeline that should fail fast         | `--restarts 0`                                   |

Where the heap cannot be watched (a runtime other than Node, or one that cannot force a garbage
collection), the heap rule and the note below are off and only the groups the memory plan asks for
apply; `check --verbose` says so once. `check --verbose` also prints one line each time the heap
makes a project start a new checker, and `check --timing` says how many checkers each project used and how many earlier processes ran out
of memory, with their time.

### When the limit is tight

Before the check builds anything, stateward adds up what it needs whatever the slices do: the
base, the results it keeps, the parsed programs and one type checker of 50 files. When that is
more than 70% of the limit, renewing a checker cannot free enough room, and it says so once, with
the numbers:

```text
stateward: info: memory is tight: the parsed code and one type checker need about 2,400 MB of the 3,072 MB limit, so the check may be slow or run out of memory
  = fix: raise the limit with `--max-memory 5120` or `maxMemory: 5120` in the config
```

The suggested limit leaves the parsed code under half of it, rounded up to 512 MB. When the
machine (or the container) cannot give that much, the note says how much it can give. In a
terminal, outside CI, stateward then asks `Continue with 3,072 MB? [Y/n]`: Enter or `y` continues,
`n` stops with exit code 2 and says nothing more than that it stopped. Everywhere else (CI, hooks,
pipes, the language server, and a command whose output goes to a pager such as `check | less`) it
prints the note and continues. `--yes` or `STATEWARD_YES=1` skips the question. The note and the
question come once for a command (`check --fix` checks twice), and a restarted process does not
print the note again. A limit below what parsing needs still stops the check before it starts.

### Recipes

Each recipe sets the limit and the setting by environment variable, restores the results cache
(`node_modules/.cache/stateward`, or the folder `STATEWARD_CACHE_DIR` names) and runs the check.
A cache that is restored makes a restart, and the next run, start from the files already checked.

GitHub Actions (`npx stateward init --ci github` writes the cache steps; add the settings):

```yaml
- run: npx --no stateward check --format github --max-memory 6144
  env:
    STATEWARD_SLICES: heap:0.6
```

GitLab CI:

```yaml
stateward:
  variables:
    STATEWARD_SLICES: heap:0.6
  cache:
    paths:
      - node_modules/.cache/stateward
  script:
    - npx --no stateward check --max-memory 6144
```

CircleCI:

```yaml
- restore_cache:
    keys:
      - stateward-{{ checksum "package-lock.json" }}
- run:
    command: npx --no stateward check --max-memory 6144
    environment:
      STATEWARD_SLICES: heap:0.6
- save_cache:
    key: stateward-{{ checksum "package-lock.json" }}
    paths:
      - node_modules/.cache/stateward
```

Azure Pipelines:

```yaml
- task: Cache@2
  inputs:
    key: 'stateward | "$(Agent.OS)" | package-lock.json'
    path: node_modules/.cache/stateward
- script: npx --no stateward check --max-memory 6144
  env:
    STATEWARD_SLICES: heap:0.6
```

Jenkins, or any job in a Docker container: set the container's memory limit (stateward plans from
it), keep the cache folder on a volume, and pass the settings as environment variables:

```bash
docker run --memory 8g -e STATEWARD_SLICES=heap:0.6 -e STATEWARD_RESTARTS=2 \
  -v stateward-cache:/app/node_modules/.cache/stateward \
  my-image npx --no stateward check --max-memory 6144
```

### Less memory than the project needs

A memory limit you set is also a budget the check plans for. Before building anything, stateward
reads the project's files (a few seconds on a large one) and estimates from their size how many
files one TypeScript type checker can take within it. With `auto` it starts a new checker after
each group of that many files, and prints the plan once:

```text
stateward: info: memory budget 3,328 MB: 16 slices of about 677 files
```

The estimate is fitted on a few projects. A project whose types are denser holds several times
more, which is what the heap rule in `auto` is for.

The findings are the same with any number of slices; more slices use less memory and take longer
(on a project of 10,822 files: 127 s and 4.5 GB with one checker, 267 s and 3.43 GB in 16 slices).
The plan depends only on the project and the budget, so the same budget gives the same plan on
every machine.

Reading the project is not split, so a budget has a minimum. Below it, the check stops before it
starts, exits with 2, and gives the budget it needs:

```text
stateward: memory budget 3,072 MB is below the 3,328 MB `tsconfig.json` needs: 21,612 files to parse and bind, 97 million characters
  = fix: set `--max-memory 3328` or `maxMemory: 3328` in the config, or more
```

With several tsconfig files, stateward checks one project at a time and lets it go before the
next, so the largest project decides the memory, not their sum.

## Why is it slow?

`check --timing` prints where the time went after the summary:

```text
Timing (the check took 26,562 ms; peak memory 1076.7 MB; live heap after the files 805.9 MB):
  building programs        1,880 ms    7.1%  parsing and binding
  type questions          15,081 ms   56.8%  the type checking the rules ask for, shared by every rule
  rules                    8,210 ms   30.9%  their own work
  ...
       time  share       type  rule
   1,353 ms   5.1%   7,352 ms  ownership/state-written-outside-owner (summarize 1,319 ms, check 34 ms); 555 files
   1,283 ms   4.8%   1,046 ms  errors/throws (summarize 1,014 ms, check 268 ms); 555 files
```

- **peak memory** is the most the process held. It follows the heap limit: under a higher limit
  the garbage collector runs later, so the peak is higher for the same work.
- **live heap after the files** is what was still in use after a full garbage collection, read
  when each project's files were checked, before its program was let go: the largest reading
  (the program, its type checker and the results so far). It is close to what the check needs.
  `--timing` forces those collections, which take a moment that "the check took" leaves out.
- **type questions** is the time rules spend asking TypeScript about types. The first question
  about a node or a symbol does the type checking; later questions reuse it, whichever rule asks.
- Each rule's **time** is its own work, outside type questions; **type** is its time in type
  questions, the type checking it was first to ask for included. Turning a rule off saves its
  time, and part of its type time only when no other rule asks the same questions.

The first run after copying or cloning a project can be much slower in building programs: the
operating system reads its files from disk for the first time. Compare timings on a second run.

A large share in building programs means many files; check `include` and `exclude`. A rule with a
large time and a small **type** is slow in its own code; please
[report it](https://github.com/khoing1111/ts-stateward/issues) with this output.
