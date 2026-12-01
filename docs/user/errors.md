# Errors: what can throw, and who handles it

TypeScript does not track what a function can throw. A `catch (e)` gets `unknown`, and the compiler
reports nothing when a new error starts reaching it. The errors pack infers what each function can
throw from the code, its `@throws` tags and the `facts` of the packages it calls, and shows the
result in the editor and in `check`.

## What it shows

In VS Code:

- **A grey hint after a function's signature** with the errors it can throw, or reject with for an
  async function: `throws NotFoundError | ParseError`. When part of it is unknown, the hint says
  where the unknown part comes from: ``throws ParseError (unknown from `fetchAvatar`)``.
- **A grey hint after a `catch` variable** with what its `try` can throw:
  `catch (e: NotFoundError | ParseError)`.
- **Hover** a function or a hint to see where each error comes from, call by call.
- **The lightbulb on a `catch (e)`** that handles everything the same way offers "Handle the known
  errors here, rethrow the rest". It keeps your code for the errors stateward knows and rethrows
  the others:

  ```ts
  // before
  try {
    await saveOrder(order);
  } catch (e) {
    toast("Could not save");
  }

  // after
  try {
    await saveOrder(order);
  } catch (e) {
    if (e instanceof NetworkError || e instanceof ValidationError) {
      toast("Could not save");
    } else {
      throw e;
    }
  }
  ```

  It is offered only when the result compiles. `--fix` never applies it, because rethrowing
  changes what happens to the errors it did not know.

In the terminal and CI, the rules report what is missing:

| Rule | Reports |
| --- | --- |
| [catch-misses-error](../rules/errors/catch-misses-error.md) | A `catch` that branches with `instanceof` but misses an error its `try` can throw |
| [catch-hides-unexpected](../rules/errors/catch-hides-unexpected.md) | A `catch` that handles some errors and discards all the others |
| [throws-doc-mismatch](../rules/errors/throws-doc-mismatch.md) | A `@throws` tag that misses an error the function can throw, or lists one it cannot |
| [must-handle-error](../rules/errors/must-handle-error.md) | A call that can throw an error you marked `@mustHandle`, with no `catch` for it |
| [finally-can-throw](../rules/errors/finally-can-throw.md) | A `finally` that can throw and replace the error in flight |
| [render-throw-without-boundary](../rules/errors/render-throw-without-boundary.md) | A component that can throw while rendering, with no error boundary above it |
| [result-ignored](../rules/errors/result-ignored.md), [result-unchecked](../rules/errors/result-unchecked.md) | A returned failure (a `Result`, `{ error }`) that is ignored or used without a check |

## Turn it on

```bash
npm install --save-dev @stateward/plugin-errors
```

```ts
import { defineConfig } from "stateward";
import { errors } from "@stateward/plugin-errors";

export default defineConfig({ plugins: [errors()], preset: "recommended" });
```

The hints and the hover come from `errors/throws-doc-mismatch` and show once that rule is on. Both
presets include it; with `rollout: true`, it is on once `stateward next` reaches it. The hints
appear after the first project check. To hide them, set `stateward.inlayHints.throws` or
`stateward.inlayHints.catchVariable` to `false` in VS Code's settings.

## Where the answers come from

For each call, stateward takes the first source that answers:

1. **Your code.** It follows what each function throws through the functions it calls, across
   files: `throw new X()`, rethrows, and what a `catch` lets through. A `throw` no value reaches
   is not counted: the `default` of a `switch` whose cases cover every value of its type, a
   `throw` after `if` statements that return for every value, or one that names a value
   TypeScript has narrowed to `never`.
2. **Your `@throws` tags.** `/** @throws {NotFoundError} */` on a function, also on one declared
   without a body (`declare function`, a `.d.ts` of the same package as the calling file).
3. **Your config's `facts`**, for a package's function:
   `facts: { axios: { "@versions": "^1.7.0", get: { throws: ["AxiosError"] } } }`. An error class
   of the package takes `extends`, so its parents can be followed:
   `{ QueryFailedError: { extends: "TypeORMError" } }`. `"@versions"` is optional: with it, the
   lines apply only to a project that runs a version in that range, and a call they name is
   "not checked" in any other.
4. **The facts a pack ships**, in the same shape; your config's line for the same function wins.
5. **Unknown** otherwise: "its errors are not stated". A package is known by its types, the
   pack's model and your `facts`; its code is not read, and neither are the doc comments of its
   declarations (a `@throws` in its `.d.ts` is not a promise to the caller). A package without
   types gives "not checked" too. stateward does not guess: the hint gives the `facts` line to
   add, and `npx stateward deps` lists the library calls still unknown.

`throws` states what a call throws synchronously, and `rejects` what the promise it returns
rejects with. A line of the other kind does not settle the call, and the config warns with the
kind that fits.

## What the rules check, and what they leave out

stateward checks the code you own, where it can read every path, and knows a package only by
what it promises. A rule reports what it is sure of, from your code, your `@throws` tags, your
`facts` and the facts the packs ship. A package call whose errors no line states is left out of
the answer: it does not make the place "not checked", and it is not guessed.

- `nestjs/error-becomes-500` judges a route on the errors it knows. The routes that call package
  functions whose errors are not stated are counted in one line at the end of the run, such as
  "12 places call package functions whose errors are not stated
  (nestjs/error-becomes-500 12); `stateward coverage --facts` lists them". The JSON output always gives
  the count as `unstated`, `0` included. The rule's option `unstatedCalls: "not-checked"` makes each such route
  "not checked" instead.
- `catch-misses-error` reports the classes a `catch` misses among those it knows; a package call
  whose errors are not stated adds a note to the finding, not a "not checked".
- `throws-doc-mismatch` keeps a `@throws` tag true, which is a guarantee you state: a package call
  whose errors are not stated stops its proof, so it stays "not checked" there, with the line to
  add.

## State your intent

Three JSDoc tags state what a type cannot express:

- `@throws {X}`: this function can throw `X`. `throws-doc-mismatch` keeps the tag true.
- `@mustHandle`: on an error class, every call that can throw it must catch it by name or pass it
  on with `@throws`. Use it for errors with a real recovery (a payment declined, a session expired).
- `@neverRejects`: on a function or a callback prop, it catches and reports its own failures, so
  the async rules do not ask its callers to.

## Limits

- Errors from the runtime's own checks, such as a `TypeError` from reading a property of
  `undefined` or a `RangeError`, are not tracked. They are bugs, not states to handle.
- A call through a value stateward cannot resolve, such as a callback passed in or `any`, is
  unknown.
- Hints need the first project check to finish, so they appear shortly after VS Code starts.
