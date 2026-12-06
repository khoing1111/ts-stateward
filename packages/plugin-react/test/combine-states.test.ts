import { readFileSync } from "node:fs";
import path from "node:path";
import { describe as group, expect, it } from "vitest";
import { createChecker, defineRule, parseConfig } from "@stateward/core";
import type { Finding, Plugin, RuleConfig } from "@stateward/core";
import { checkFixture, typeErrors } from "@stateward/core/testing";
import { combineStates } from "../src/combine-states.js";
import { react } from "../src/index.js";
import { valueWords } from "../src/combine-states-text.js";
import { componentsIn, extractComponent } from "../src/state-model.js";
import { check, fixture, inCopy, shown, type Shown } from "./helpers.js";

const RULE = "react/convention/combine-states-to-eliminate-invalid-state";
const IGNORE = `// stateward-ignore ${RULE}: the notice keeps its text while it fades out`;
const dir = fixture("combine-states");
const file = (name: string): string => path.join(dir, name);
const ours = (findings: readonly Finding[]): Finding[] =>
  findings.filter((finding) => finding.ruleId === RULE);
const run = (config: RuleConfig = "info", where: string = dir): Finding[] =>
  ours(check(where, { [RULE]: config }));

class CombineStatesTestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CombineStatesTestError";
  }
}

const ignoreWay = `- or keep both on purpose: \`// stateward-ignore ${RULE}: <why>\``;

const expected: Shown[] = [
  {
    rule: RULE,
    severity: "info",
    file: "AppLock.tsx",
    at: "isUnlocking",
    message: "`isUnlocking` is never true while `error !== undefined`",
    hint: [
      "one of",
      "- combine them into one state:",
      "    type UnlockingState =",
      '      | { status: "idle" }',
      '      | { status: "unlocking" }',
      '      | { status: "error"; error: string }',
      "    // keeps the 4 combinations the code reaches; changes 4 setter calls and 3 reads",
      ignoreWay,
    ].join("\n"),
    notes: [
      "AppLock.tsx: useState(false): `isUnlocking` false, `error` `undefined`: the initial values, and 1 more place",
      "AppLock.tsx: setError(undefined): `isUnlocking` true, `error` `undefined`: `onUnlock` (line 10)",
      'AppLock.tsx: setIsUnlocking(false): `isUnlocking` false, `error` `""`: `onUnlock` (line 14)',
      "AppLock.tsx: setIsUnlocking(false): `isUnlocking` false, `error` a non-empty string: `onUnlock` (line 14)",
      "AppLock.tsx: isUnlocking: never: `isUnlocking` true, `error !== undefined`",
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Corpus.tsx",
    at: "completion",
    message: '`step` always equals `completion === null ? "form" : "done"`',
    hint: [
      "one of",
      '- combine them: keep `completion` and compute `const step = completion === null ? "form" : "done"`',
      ignoreWay,
    ].join("\n"),
    notes: [
      'Corpus.tsx: useState<"form" | "done">("form"): `step` `"form"`, `completion` `null`: the initial values, and 1 more place',
      'Corpus.tsx: setCompletion("shared"): `step` `"done"`, `completion` a non-empty string: the function at line 61',
      'Corpus.tsx: completion: never: `step` `"done"`, `completion` `null` or `""`',
      'Corpus.tsx: completion: never: `step` `"form"`, `completion !== null`',
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Marked.tsx",
    at: "shown",
    message: "`shown` always equals `message !== null`",
    hint: [
      "one of",
      "- combine them: keep `message` and compute `const shown = message !== null`",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Marked.tsx: useState(false): `shown` false, `message` `null`: the initial values, and 1 more place",
      'Marked.tsx: setMessage(next): `shown` true, `message` `""`: `open` (line 28)',
      "Marked.tsx: setMessage(next): `shown` true, `message` a non-empty string: `open` (line 28)",
      "Marked.tsx: shown: never: `shown` false, `message !== null`",
      "Marked.tsx: shown: never: `shown` true, `message` `null`",
    ],
    fixes: [
      "Marked.tsx@667:  | Marked.tsx@774: \n  const shown = message !== null; | Marked.tsx@810:  | Marked.tsx@881: ",
    ],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Paths.tsx",
    at: "text",
    message: "`busy` always equals `text !== null`",
    hint: [
      "one of",
      "- combine them: keep `text` and compute `const busy = text !== null`",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Paths.tsx: useState(false): `busy` false, `text` `null`: the initial values, and 1 more place",
      'Paths.tsx: setText("Saving"): `busy` true, `text` a non-empty string: `start` (line 11)',
      "Paths.tsx: text: never: `busy` false, `text !== null`",
      'Paths.tsx: text: never: `busy` true, `text` `null` or `""`',
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Paths.tsx",
    at: "cell",
    message: "`found` always equals `cell !== null`",
    hint: [
      "one of",
      "- combine them: keep `cell` and compute `const found = cell !== null`",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Paths.tsx: useState(false): `found` false, `cell` `null`: the initial values, and 1 more place",
      "Paths.tsx: setCell(value): `found` true, `cell` a non-empty string: `search` (line 55)",
      "Paths.tsx: cell: never: `found` false, `cell !== null`",
      'Paths.tsx: cell: never: `found` true, `cell` `null` or `""`',
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "unknown",
    file: "Paths.tsx",
    at: "open",
    message:
      "not checked: which combinations `open` and `title` take: the rule could not follow every setter call in `DefaultValue`",
    hint: "a limit of the rule, not a problem in the code; an ignore comment above the component turns the rule off there",
    notes: [],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Paths.tsx",
    at: "title",
    message: "`open` always equals `title !== null`",
    hint: [
      "one of",
      "- combine them: keep `title` and compute `const open = title !== null`",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Paths.tsx: useState(false): `open` false, `title` `null`: the initial values, and 1 more place",
      'Paths.tsx: setTitle("Title"): `open` true, `title` a non-empty string: `show` (line 82)',
      "Paths.tsx: title: never: `open` false, `title !== null`",
      'Paths.tsx: title: never: `open` true, `title` `null` or `""`',
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Paths.tsx",
    at: "isLocked",
    message: "`isLocked` always equals `reason !== null`",
    hint: [
      "one of",
      "- combine them: keep `reason` and compute `const isLocked = reason !== null`",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Paths.tsx: useState(false): `isLocked` false, `reason` `null`: the initial values, and 1 more place",
      'Paths.tsx: setReason(why): `isLocked` true, `reason` `""`: `lock` (line 103)',
      "Paths.tsx: setReason(why): `isLocked` true, `reason` a non-empty string: `lock` (line 103)",
      "Paths.tsx: isLocked: never: `isLocked` false, `reason !== null`",
      "Paths.tsx: isLocked: never: `isLocked` true, `reason` `null`",
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Paths.tsx",
    at: "setOpen(false)",
    message:
      "line 157 sets `open` to false and keeps `message`; every other write that sets `open` to false also sets `message` to `null`",
    hint: [
      "one of",
      "- combine them: keep `message` and compute `const open = message !== null`; this also changes what line 157 does: it also sets `message` to `null`",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Paths.tsx: useState(false): `open` false, `message` `null`: the initial values, and 1 more place",
      'Paths.tsx: save(): `open` false, `message` `""`: `show` (line 158) when `save()` throws',
      "Paths.tsx: save(): `open` false, `message` a non-empty string: `show` (line 158) when `save()` throws keeps `message`",
      'Paths.tsx: setMessage(text): `open` true, `message` `""`: `show` (line 160)',
      "Paths.tsx: setMessage(text): `open` true, `message` a non-empty string: `show` (line 160)",
      "Paths.tsx: setOpen(false): never: `open` true, `message` `null`",
      "Paths.tsx: message: `message` is shown only when `open` is true",
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Paths.tsx",
    at: "open",
    message: "`open` always equals `item !== null`",
    hint: [
      "one of",
      "- combine them: keep `item` and compute `const open = item !== null`",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Paths.tsx: useState(false): `open` false, `item` `null`: the initial values, and 1 more place",
      'Paths.tsx: setOpen(true): `open` true, `item` `""`: `show` (line 179)',
      "Paths.tsx: setOpen(true): `open` true, `item` a non-empty string: `show` (line 179)",
      "Paths.tsx: open: never: `open` false, `item !== null`",
      "Paths.tsx: open: never: `open` true, `item` `null`",
    ],
    fixes: [
      "Paths.tsx@4593:  | Paths.tsx@4692: \n  const open = item !== null; | Paths.tsx@4759:  | Paths.tsx@4842: ",
    ],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Paths.tsx",
    at: "error",
    message: "`busy` is never false while `error !== null`",
    hint: [
      "one of",
      "- combine them into one state:",
      "    type BusyState =",
      '      | { status: "idle" }',
      '      | { status: "busy" }',
      '      | { status: "error"; error: string }',
      "    // keeps the 4 combinations the code reaches; changes 4 setter calls and 2 reads",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Paths.tsx: useState(false): `busy` false, `error` `null`: the initial values, and 1 more place",
      "Paths.tsx: data.items[0].name: `busy` true, `error` `null`: `start` (line 203) when `data.items[0].name` throws",
      'Paths.tsx: setError(name): `busy` true, `error` `""`: `start` (line 202)',
      "Paths.tsx: setError(name): `busy` true, `error` a non-empty string: `start` (line 202)",
      "Paths.tsx: error: never: `busy` false, `error !== null`",
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Paths.tsx",
    at: "busy",
    message: "`busy` always equals `error !== null`",
    hint: [
      "one of",
      "- combine them: keep `error` and compute `const busy = error !== null`",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Paths.tsx: useState(false): `busy` false, `error` `null`: the initial values, and 1 more place",
      'Paths.tsx: setError(name): `busy` true, `error` `""`: `start` (line 222)',
      "Paths.tsx: setError(name): `busy` true, `error` a non-empty string: `start` (line 222)",
      "Paths.tsx: busy: never: `busy` false, `error !== null`",
      "Paths.tsx: busy: never: `busy` true, `error` `null`",
    ],
    fixes: [
      "Paths.tsx@5710:  | Paths.tsx@5811: \n  const busy = error !== null; | Paths.tsx@5836:  | Paths.tsx@5938: ",
    ],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Paths.tsx",
    at: "busy",
    message: "`busy` always equals `error !== null`",
    hint: [
      "one of",
      "- combine them: keep `error` and compute `const busy = error !== null`",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Paths.tsx: useState(false): `busy` false, `error` `null`: the initial values, and 1 more place",
      'Paths.tsx: setError(value): `busy` true, `error` `""`: `start` (line 242)',
      "Paths.tsx: setError(value): `busy` true, `error` a non-empty string: `start` (line 242)",
      "Paths.tsx: busy: never: `busy` false, `error !== null`",
      "Paths.tsx: busy: never: `busy` true, `error` `null`",
    ],
    fixes: [
      "Paths.tsx@6204:  | Paths.tsx@6305: \n  const busy = error !== null; | Paths.tsx@6330:  | Paths.tsx@6455: ",
    ],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Paths.tsx",
    at: "result",
    message: "`busy` is never false while `result` is a non-empty string",
    hint: [
      "one of",
      "- combine them into one state:",
      "    type BusyState =",
      '      | { status: "idle" }',
      '      | { status: "busy" }',
      '      | { status: "result"; result: string }',
      "    // keeps the 3 combinations the code reaches; changes 4 setter calls and 2 reads",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Paths.tsx: useState(false): `busy` false, `result` `null`: the initial values, and 1 more place",
      "Paths.tsx: lines(): `busy` true, `result` `null`: `start` (line 269) when `lines()` throws",
      'Paths.tsx: setResult("done"): `busy` true, `result` a non-empty string: `start` (line 268)',
      "Paths.tsx: result: never: `busy` false, `result !== null`",
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Paths.tsx",
    at: "error",
    message: "`busy` is never false while `error !== null`",
    hint: [
      "one of",
      "- combine them into one state:",
      "    type BusyState =",
      '      | { status: "idle" }',
      '      | { status: "busy" }',
      '      | { status: "error"; error: string }',
      "    // keeps the 4 combinations the code reaches; changes 4 setter calls and 2 reads",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Paths.tsx: useState(false): `busy` false, `error` `null`: the initial values, and 1 more place",
      "Paths.tsx: format`item ${id}`: `busy` true, `error` `null`: `start` (line 292) when the `format` template throws",
      'Paths.tsx: setError(name): `busy` true, `error` `""`: `start` (line 291)',
      "Paths.tsx: setError(name): `busy` true, `error` a non-empty string: `start` (line 291)",
      "Paths.tsx: error: never: `busy` false, `error !== null`",
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "unknown",
    file: "ProfileView.tsx",
    at: "setDeleteErrorMessage(errorMessages[error.message])",
    message:
      "not checked: which combinations `hasDeleteErrors` and `deleteErrorMessage` take: line 19 sets `deleteErrorMessage` through an unchecked index",
    hint: "the key may be missing: check it before setting the value (`?? fallback`), or turn on `noUncheckedIndexedAccess`",
    notes: [],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Reads.tsx",
    at: "setHasErrors(false)",
    message:
      'line 80 sets `hasErrors` to false and keeps `message`; every other write that sets `hasErrors` to false also sets `message` to `""`',
    hint: [
      "one of",
      "- combine them: hold `message` as `string | null`, `null` while `hasErrors` is false, and compute `const hasErrors = message !== null`; this also changes what line 80 does: it also sets `message` to `null`",
      '- or keep both and also set `message` to `""` at line 80',
      ignoreWay,
    ].join("\n"),
    notes: [
      'Reads.tsx: useState(false): `hasErrors` false, `message` `""`: the initial values, and 1 more place',
      'Reads.tsx: setHasErrors(false): `hasErrors` false, `message !== ""`: `succeed` (line 80) keeps `message`',
      'Reads.tsx: setMessage(error.message): `hasErrors` true, `message` `""`: `fail` (line 83)',
      'Reads.tsx: setMessage(error.message): `hasErrors` true, `message !== ""`: `fail` (line 83)',
      "Reads.tsx: message: `message` is shown only when `hasErrors` is true",
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Reads.tsx",
    at: "isLoading",
    message: "`isLoading` is never true while `roles !== null`",
    hint: [
      "one of",
      "- combine them into one state:",
      "    type LoadingState =",
      '      | { status: "idle" }',
      '      | { status: "loading" }',
      '      | { status: "roles"; roles: ("admin" | "member")[] }',
      "    // keeps the 4 combinations the code reaches; changes 4 setter calls and 2 reads",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Reads.tsx: useState(false): `isLoading` false, `roles` `null`: the initial values",
      "Reads.tsx: setRoles(null): `isLoading` true, `roles` `null`: `load` (line 99)",
      "Reads.tsx: setRoles(loaded): `isLoading` false, `roles` `[]`: `load` (line 102)",
      "Reads.tsx: setRoles(loaded): `isLoading` false, `roles` a non-empty array: `load` (line 102)",
      "Reads.tsx: isLoading: never: `isLoading` true, `roles !== null`",
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "unknown",
    file: "Reads.tsx",
    at: "first",
    message:
      "not checked: which combinations `first` and `second` take with the other states: their types are `any`",
    hint: "give the state a type (`useState<string | null>(null)`)",
    notes: [],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Reads.tsx",
    at: "user",
    message: "`isOpen` is never false while `user !== null`",
    hint: [
      "one of",
      "- combine them into one state:",
      "    type OpenState =",
      '      | { status: "idle" }',
      '      | { status: "open" }',
      '      | { status: "user"; user: User }',
      "    // keeps the 3 combinations the code reaches; changes 4 setter calls and 2 reads",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Reads.tsx: useState(false): `isOpen` false, `user` `null`: the initial values, and 1 more place",
      "Reads.tsx: setUser(current): `isOpen` true, `user` `null`: `open` (line 128)",
      "Reads.tsx: setUser(current): `isOpen` true, `user !== null`: `open` (line 128)",
      "Reads.tsx: user: never: `isOpen` false, `user !== null`",
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Reads.tsx",
    at: "status",
    message: '`status` always equals `label === null ? "idle" : "saving"`',
    hint: [
      "one of",
      '- combine them: keep `label` and compute `const status = label === null ? "idle" : "saving"`',
      ignoreWay,
    ].join("\n"),
    notes: [
      'Reads.tsx: useState<Status>("idle"): `status` `"idle"`, `label` `null`: the initial values, and 1 more place',
      'Reads.tsx: setLabel(text as string): `status` `"saving"`, `label` `""`: `save` (line 150)',
      'Reads.tsx: setLabel(text as string): `status` `"saving"`, `label` a non-empty string: `save` (line 150)',
      'Reads.tsx: status: never: `status` `"idle"`, `label !== null`',
      'Reads.tsx: status: never: `status` `"saving"`, `label` `null`',
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "SaveButton.tsx",
    at: "isDisabled",
    message: "`isDisabled` always equals `disabledText !== null`",
    hint: [
      "one of",
      "- combine them: keep `disabledText` and compute `const isDisabled = disabledText !== null`",
      ignoreWay,
    ].join("\n"),
    notes: [
      "SaveButton.tsx: useState(false): `isDisabled` false, `disabledText` `null`: the initial values, and 1 more place",
      'SaveButton.tsx: setDisabledText(reason): `isDisabled` true, `disabledText` `""`: `lock` (line 8)',
      "SaveButton.tsx: setDisabledText(reason): `isDisabled` true, `disabledText` a non-empty string: `lock` (line 8)",
      "SaveButton.tsx: isDisabled: never: `isDisabled` false, `disabledText !== null`",
      "SaveButton.tsx: isDisabled: never: `isDisabled` true, `disabledText` `null`",
    ],
    fixes: [
      "SaveButton.tsx@96:  | SaveButton.tsx@223: \n  const isDisabled = disabledText !== null; | SaveButton.tsx@261:  | SaveButton.tsx@345: ",
    ],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Unknown.tsx",
    at: "failed",
    message: "`failed` always equals `error !== null`",
    hint: [
      "one of",
      "- combine them: keep `error` and compute `const failed = error !== null`",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Unknown.tsx: useState(false): `failed` false, `error` `null`: the initial values, and 1 more place",
      'Unknown.tsx: setError(caught instanceof Error ? caught.message : "Save failed"): `failed` true, `error` `""`: `submit` (line 14)',
      'Unknown.tsx: setError(caught instanceof Error ? caught.message : "Save failed"): `failed` true, `error` a non-empty string: `submit` (line 14)',
      "Unknown.tsx: failed: never: `failed` false, `error !== null`",
      "Unknown.tsx: failed: never: `failed` true, `error` `null`",
    ],
    fixes: [
      "Unknown.tsx@195:  | Unknown.tsx@294: \n  const failed = error !== null; | Unknown.tsx@356:  | Unknown.tsx@425: ",
    ],
  },
  {
    rule: RULE,
    severity: "unknown",
    file: "Unknown.tsx",
    at: "error",
    message:
      "not checked: which combinations `error` takes with the other states: line 31 sets it to an untyped value",
    hint: "give the value a type, or declare the state's type (`useState<string | null>(null)`)",
    notes: [],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "unknown",
    file: "Unknown.tsx",
    at: "error",
    message:
      "not checked: which combinations `error` takes with the other states: its setter is passed on at line 48",
    hint: "declare the state's type (`useState<string | null>(null)`): a setter passed on can store any value",
    notes: [],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "unknown",
    file: "Unknown.tsx",
    at: "last",
    message:
      "not checked: which combinations `last` takes with the other states: it takes a number literal and numbers",
    hint: "declare the state's type (`useState<number | null>(null)`): a number literal such as `0` cannot be told apart from other numbers",
    notes: [],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "unknown",
    file: "Unknown.tsx",
    at: "error",
    message:
      "not checked: which combinations `error` takes with the other states: its type is `any`",
    hint: "give the state a type (`useState<string | null>(null)`)",
    notes: [],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Unknown.tsx",
    at: "loading",
    message: "`loading` is never true while `roles !== undefined`",
    hint: [
      "one of",
      "- combine them into one state:",
      "    type LoadingState =",
      '      | { status: "idle" }',
      '      | { status: "loading" }',
      '      | { status: "roles"; roles: ("admin" | "member")[] | ("guest" | "member")[] }',
      "    // keeps the 4 combinations the code reaches; changes 4 setter calls and 2 reads",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Unknown.tsx: useState(false): `loading` false, `roles` `undefined`: the initial values",
      "Unknown.tsx: setRoles(undefined): `loading` true, `roles` `undefined`: `show` (line 89)",
      "Unknown.tsx: setRoles(isStaff ? staff : visitors): `loading` false, `roles` `[]`: `show` (line 92)",
      "Unknown.tsx: setRoles(isStaff ? staff : visitors): `loading` false, `roles` a non-empty array: `show` (line 92)",
      "Unknown.tsx: loading: never: `loading` true, `roles !== undefined`",
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Unknown.tsx",
    at: "measuring",
    message: "`measuring` is never true while `size !== undefined`",
    hint: [
      "one of",
      "- combine them into one state:",
      "    type MeasuringState =",
      '      | { status: "idle" }',
      '      | { status: "measuring" }',
      '      | { status: "size"; size: "auto" | `${number}px` }',
      "    // keeps the 4 combinations the code reaches; changes 4 setter calls and 2 reads",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Unknown.tsx: useState(false): `measuring` false, `size` `undefined`: the initial values",
      "Unknown.tsx: setSize(undefined): `measuring` true, `size` `undefined`: `fit` (line 103)",
      'Unknown.tsx: setSize(width === undefined ? "auto" : (`${String(width)}px` as `${number}px`)): `measuring` false, `size` `""`: `fit` (line 106)',
      'Unknown.tsx: setSize(width === undefined ? "auto" : (`${String(width)}px` as `${number}px`)): `measuring` false, `size` a non-empty string: `fit` (line 106)',
      "Unknown.tsx: measuring: never: `measuring` true, `size !== undefined`",
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Wording.tsx",
    at: "showRoleUpdatePanel",
    message: "`showRoleUpdatePanel` is never true while `memberForRoleUpdate` is `undefined`",
    hint: [
      "one of",
      "- combine them into one state:",
      "    type RoleUpdatePanelState =",
      '      | { status: "idle" }',
      '      | { status: "memberForRoleUpdate"; showRoleUpdatePanel: boolean; memberForRoleUpdate: Member }',
      "    // keeps the 3 combinations the code reaches; changes 3 setter calls and 2 reads",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Wording.tsx: useState(false): `showRoleUpdatePanel` false, `memberForRoleUpdate` `undefined`: the initial values",
      "Wording.tsx: setShowRoleUpdatePanel(true): `showRoleUpdatePanel` true, `memberForRoleUpdate !== undefined`: `handleManageAccess` (line 12)",
      "Wording.tsx: setShowRoleUpdatePanel(false): `showRoleUpdatePanel` false, `memberForRoleUpdate !== undefined`: `onClick` (line 23) keeps `memberForRoleUpdate`",
      "Wording.tsx: showRoleUpdatePanel: never: `showRoleUpdatePanel` true, `memberForRoleUpdate` `undefined`",
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Wording.tsx",
    at: "errorMessage",
    message: '`status` is never `"loading"` while `errorMessage !== ""`',
    hint: [
      "one of",
      '- combine them: hold `errorMessage` as `string | null`, `null` while `status` is `"loading"`, and compute `const status = errorMessage === null ? "loading" : "error"`',
      ignoreWay,
    ].join("\n"),
    notes: [
      'Wording.tsx: useState<"loading" | "error">("loading"): `status` `"loading"`, `errorMessage` `""`: the initial values',
      'Wording.tsx: setErrorMessage(result.error || "SSO authentication failed."): `status` `"error"`, `errorMessage` `""`: the `then` callback (line 39)',
      'Wording.tsx: setErrorMessage(result.error || "SSO authentication failed."): `status` `"error"`, `errorMessage !== ""`: the `then` callback (line 39), and 1 more place',
      'Wording.tsx: errorMessage: never: `status` `"loading"`, `errorMessage !== ""`',
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Wording.tsx",
    at: "isNodeSelectorOpen",
    message:
      "at most one of `isNodeSelectorOpen`, `isTextAlignmentSelectorOpen` and `isColorSelectorOpen` is set at a time",
    hint: [
      "one of",
      "- combine them into one state:",
      "    type NodeSelectorOpenState =",
      '      | { status: "idle" }',
      '      | { status: "nodeSelectorOpen" }',
      '      | { status: "textAlignmentSelectorOpen" }',
      '      | { status: "colorSelectorOpen" }',
      "    // keeps the 4 combinations the code reaches; changes 12 setter calls and 3 reads",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Wording.tsx: useState(false): `isNodeSelectorOpen` false, `isTextAlignmentSelectorOpen` false, `isColorSelectorOpen` false: the initial values, and 1 more place",
      "Wording.tsx: setIsColorSelectorOpen(false): `isNodeSelectorOpen` true, `isTextAlignmentSelectorOpen` false, `isColorSelectorOpen` false: `openNode` (line 63)",
      "Wording.tsx: setIsColorSelectorOpen(false): `isNodeSelectorOpen` false, `isTextAlignmentSelectorOpen` true, `isColorSelectorOpen` false: `openAlignment` (line 68)",
      "Wording.tsx: setIsTextAlignmentSelectorOpen(false): `isNodeSelectorOpen` false, `isTextAlignmentSelectorOpen` false, `isColorSelectorOpen` true: `openColor` (line 71)",
      "Wording.tsx: isNodeSelectorOpen: never: two or more of `isNodeSelectorOpen`, `isTextAlignmentSelectorOpen` and `isColorSelectorOpen` set at a time",
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Wording.tsx",
    at: "moveToIssue",
    message: "`moveToIssue` is never true while `issueToEdit` is `undefined`",
    hint: [
      "one of",
      "- combine them into one state:",
      "    type MoveToIssueState =",
      '      | { status: "idle" }',
      '      | { status: "issueToEdit"; moveToIssue: boolean; issueToEdit: DraftIssue }',
      "    // keeps the 3 combinations the code reaches; changes 5 setter calls and 2 reads",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Wording.tsx: useState(false): `moveToIssue` false, `issueToEdit` `undefined`: the initial values, and 1 more place",
      "Wording.tsx: setCreateUpdateIssueModal(true): `moveToIssue` false, `issueToEdit !== undefined`: `edit` (line 92)",
      "Wording.tsx: setCreateUpdateIssueModal(true): `moveToIssue` true, `issueToEdit !== undefined`: `move` (line 100)",
      "Wording.tsx: moveToIssue: never: `moveToIssue` true, `issueToEdit` `undefined`",
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "unknown",
    file: "Wording.tsx",
    at: "peeked",
    message:
      "not checked: which combinations `peeked` takes with the other states: its type `TIssue` does not resolve",
    hint: "install or generate the package that declares the type",
    notes: [],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Wording.tsx",
    at: "a",
    message: "at most one of `a`, `b`, `c`, `d`, `e`, `f` and `g` is set at a time",
    hint: [
      "one of",
      "- combine them into one state:",
      "    type AState =",
      '      | { status: "idle" }',
      '      | { status: "a" }',
      '      | { status: "b" }',
      '      | { status: "c" }',
      '      | { status: "d" }',
      '      | { status: "e" }',
      "      // and 2 more cases",
      "    // keeps the 8 combinations the code reaches; changes 56 setter calls and 7 reads",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Wording.tsx: useState(false): `a` false, `b` false, `c` false, `d` false, `e` false, `f` false, `g` false: the initial values, and 1 more place",
      "Wording.tsx: setG(false): `a` true, `b` false, `c` false, `d` false, `e` false, `f` false, `g` false: `openA` (line 138)",
      "Wording.tsx: setG(false): `a` false, `b` true, `c` false, `d` false, `e` false, `f` false, `g` false: `openB` (line 139)",
      "Wording.tsx: setG(false): `a` false, `b` false, `c` true, `d` false, `e` false, `f` false, `g` false: `openC` (line 140)",
      "Wording.tsx: setG(false): `a` false, `b` false, `c` false, `d` true, `e` false, `f` false, `g` false: `openD` (line 141)",
      "Wording.tsx: setG(false): `a` false, `b` false, `c` false, `d` false, `e` true, `f` false, `g` false: `openE` (line 142)",
      "Wording.tsx: setG(false): and 2 more rows reached",
      "Wording.tsx: a: never: two or more of `a`, `b`, `c`, `d`, `e`, `f` and `g` set at a time",
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Wording.tsx",
    at: "step",
    message: '`step` is never `"saving"` while `result !== null`',
    hint: [
      "one of",
      "- combine them into one state:",
      "    type StepState =",
      '      | { step: "idle"; result: string | null }',
      '      | { step: "saving" }',
      "    // keeps the 4 combinations the code reaches; changes 4 setter calls and 2 reads",
      ignoreWay,
    ].join("\n"),
    notes: [
      'Wording.tsx: useState<"idle" | "saving">("idle"): `step` `"idle"`, `result` `null`: the initial values, and 1 more place',
      'Wording.tsx: setResult(null): `step` `"saving"`, `result` `null`: `start` (line 168)',
      'Wording.tsx: setResult(send()): `step` `"idle"`, `result` `""`: `finish` (line 172)',
      'Wording.tsx: setResult(send()): `step` `"idle"`, `result` a non-empty string: `finish` (line 172)',
      'Wording.tsx: step: never: `step` `"saving"`, `result !== null`',
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "unknown",
    file: "Wording.tsx",
    at: "s1",
    message:
      "not checked: which combinations `s1`, `s2`, `s3` and 10 more take: 13 states have more than 4096 combinations",
    hint: "states set in one function are checked together: set fewer of them in one function, or add an ignore comment above the component",
    notes: [],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Wording.tsx",
    at: "setIsDraggedOver(false)",
    message:
      "line 233 sets `isDraggedOver` to false and keeps `closestEdge`; every other write that sets `isDraggedOver` to false also sets `closestEdge` to `null`",
    hint: [
      "one of",
      "- combine them into one state; this also changes what line 233 does: it also sets `closestEdge` to `null`:",
      "    type DraggedOverState =",
      '      | { status: "idle" }',
      '      | { status: "draggedOver" }',
      '      | { status: "closestEdge"; closestEdge: string }',
      "    // keeps 4 of the 6 combinations the code reaches; changes 5 setter calls and 2 reads",
      "- or keep both and also set `closestEdge` to `null` at line 233",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Wording.tsx: useState(false): `isDraggedOver` false, `closestEdge` `null`: the initial values, and 2 more places",
      "Wording.tsx: setClosestEdge(edge): `isDraggedOver` true, `closestEdge` `null`: `enter` (line 226)",
      'Wording.tsx: setClosestEdge(edge): `isDraggedOver` true, `closestEdge` `""`: `enter` (line 226)',
      "Wording.tsx: setClosestEdge(edge): `isDraggedOver` true, `closestEdge` a non-empty string: `enter` (line 226)",
      'Wording.tsx: setIsDraggedOver(false): `isDraggedOver` false, `closestEdge` `""`: `drop` (line 233)',
      "Wording.tsx: setIsDraggedOver(false): `isDraggedOver` false, `closestEdge` a non-empty string: `drop` (line 233) keeps `closestEdge`",
      "Wording.tsx: closestEdge: `closestEdge` is shown only when `isDraggedOver` is true",
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Wording.tsx",
    at: "reviewedAt",
    message: "`reviewedAt` is never `null` while `usage !== null`",
    hint: [
      "one of",
      "- combine them into one state:",
      "    type ReviewedAtState =",
      '      | { status: "idle" }',
      '      | { status: "reviewedAt"; reviewedAt: Date }',
      '      | { status: "usage"; reviewedAt: Date; usage: Usage }',
      "    // keeps the 3 combinations the code reaches; changes 2 setter calls and 2 reads",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Wording.tsx: useState<Date | null>(null): `reviewedAt` `null`, `usage` `null`: the initial values",
      "Wording.tsx: setUsage(next): `reviewedAt !== null`, `usage` `null`: `load` (line 252)",
      "Wording.tsx: setUsage(next): `reviewedAt !== null`, `usage !== null`: `load` (line 252)",
      "Wording.tsx: reviewedAt: never: `reviewedAt` `null`, `usage !== null`",
    ],
    fixes: [],
  },
  {
    rule: RULE,
    severity: "info",
    file: "Wording.tsx",
    at: "pulling",
    message: "`pulling` is never true while `pulledOnce` is false",
    hint: [
      "one of",
      "- combine them: hold `pulling` as `boolean | null`, `null` while `pulledOnce` is false, and compute `const pulledOnce = pulling !== null`",
      "- or combine them into one state:",
      "    type PullingState =",
      '      | { status: "idle" }',
      '      | { status: "pulling" }',
      '      | { status: "pulledOnce" }',
      "    // keeps the 3 combinations the code reaches; changes 3 setter calls and 2 reads",
      ignoreWay,
    ].join("\n"),
    notes: [
      "Wording.tsx: useState(false): `pulling` false, `pulledOnce` false: the initial values",
      "Wording.tsx: setPulledOnce(true): `pulling` true, `pulledOnce` true: `pull` (line 269)",
      "Wording.tsx: setPulling(false): `pulling` false, `pulledOnce` true: the `setTimeout` callback (line 270) keeps `pulledOnce`",
      "Wording.tsx: pulling: never: `pulling` true, `pulledOnce` false",
    ],
    fixes: [],
  },
];

group(RULE, () => {
  it("reports the three shapes, and nothing on the counterexamples or a custom hook", () => {
    expect(shown(dir, run())).toEqual(expected);
  });

  const messagesIn = (fixtureFile: string, component: string): string[] => {
    const text = readFileSync(file(fixtureFile), "utf8");
    const start = text.indexOf(`export function ${component}(`);
    const next = text.indexOf("\nexport function ", start + 1);
    const end = next < 0 ? text.length : next;
    return run()
      .filter(
        (finding) =>
          finding.location.file === file(fixtureFile) &&
          finding.location.start > start &&
          finding.location.start < end,
      )
      .map((finding) => finding.message);
  };

  it("ends a run with the last write of each state, and leaves out writes no path reaches", () => {
    expect(messagesIn("Paths.tsx", "Overridden")).toEqual(["`busy` always equals `text !== null`"]);
    expect(messagesIn("Paths.tsx", "Unreachable")).toEqual([
      "`open` always equals `title !== null`",
    ]);
    // The replaced writes stay in the ledger, with the write that replaces them.
    const [busy] = run().filter(
      (finding) => finding.message === "`busy` always equals `text !== null`",
    );
    const evidence = busy?.kind === "problem" ? JSON.stringify(busy.evidence) : "";
    const text = readFileSync(file("Paths.tsx"), "utf8");
    const replaced = text.indexOf("setBusy(false);");
    expect(evidence).toContain(
      `"start":${String(replaced)},"end":${String(replaced + "setBusy(false)".length)}},"overriddenBy"`,
    );
  });

  it("follows `break` to its label, and starts a run at each value of `for await`", () => {
    expect(messagesIn("Paths.tsx", "Labeled")).toEqual(["`found` always equals `cell !== null`"]);
    expect(messagesIn("Paths.tsx", "Streamer")).toEqual([]);
  });

  it("says “not checked” for a component it cannot follow, and goes on with the next one", () => {
    expect(messagesIn("Paths.tsx", "DefaultValue")).toEqual([
      "not checked: which combinations `open` and `title` take: the rule could not follow every setter call in `DefaultValue`",
    ]);
    expect(messagesIn("Paths.tsx", "Unreachable")).toHaveLength(1);
  });

  it("lets a `catch` start from any point of its `try`", () => {
    expect(messagesIn("Paths.tsx", "TryRead")).toEqual([]);
    expect(messagesIn("Paths.tsx", "TryPair")).toEqual(["`open` always equals `item !== null`"]);
  });

  it("ends a run where a read the types do not vouch for can throw, and trusts typed reads", () => {
    expect(messagesIn("Paths.tsx", "NoTry")).toEqual([
      "`busy` is never false while `error !== null`",
    ]);
    expect(messagesIn("Paths.tsx", "TaggedTemplate")).toEqual([
      "`busy` is never false while `error !== null`",
    ]);
    expect(messagesIn("Paths.tsx", "IterateGenerator")).toEqual([
      "`busy` is never false while `result` is a non-empty string",
    ]);
    const kept = ["`busy` always equals `error !== null`"];
    expect(messagesIn("Paths.tsx", "TypedRead")).toEqual(kept);
    expect(messagesIn("Paths.tsx", "Destructure")).toEqual(kept);
  });

  it("finds no relation with a constant state, or from the initial values alone", () => {
    expect(messagesIn("Corpus.tsx", "SearchModal")).toEqual([]);
    expect(messagesIn("Corpus.tsx", "ColorButtons")).toEqual([]);
  });

  it("points where it did, and notes each reached row with its code, then the rows never reached", () => {
    const [finding, ...rest] = shown(
      dir,
      run().filter((each) => each.location.file === file("Corpus.tsx")),
    );
    expect(rest).toEqual([]);
    expect(finding?.at).toBe("completion");
    expect(finding?.notes).toEqual([
      'Corpus.tsx: useState<"form" | "done">("form"): `step` `"form"`, `completion` `null`: the initial values, and 1 more place',
      'Corpus.tsx: setCompletion("shared"): `step` `"done"`, `completion` a non-empty string: the function at line 61',
      'Corpus.tsx: completion: never: `step` `"done"`, `completion` `null` or `""`',
      'Corpus.tsx: completion: never: `step` `"form"`, `completion !== null`',
    ]);
    for (const each of shown(dir, run())) {
      expect(new Set(each.notes).size).toBe(each.notes.length);
      expect(each.notes.every((note) => note.length < 200)).toBe(true);
    }
  });

  it("a nullable way's change sets the data to null, as that way holds it", () => {
    const [hint] = run()
      .map((each) => each.hint)
      .filter((text) => text.includes("hold `message` as"));
    expect(hint).toContain("this also changes what line 80 does: it also sets `message` to `null`");
    expect(hint).toContain('or keep both and also set `message` to `""` at line 80');
  });

  it("says where a run ends by a throw", () => {
    const [finding] = shown(
      dir,
      run().filter((each) => each.message === "`busy` is never false while `error !== null`"),
    );
    expect(finding?.notes).toContain(
      "Paths.tsx: data.items[0].name: `busy` true, `error` `null`: `start` (line 203) when `data.items[0].name` throws",
    );
  });

  it("says what a combined state changes in a contradicting write, and all the kept state holds", () => {
    const [between] = run().filter((finding) => finding.message.startsWith("line 157 sets"));
    expect(between?.message).toBe(
      "line 157 sets `open` to false and keeps `message`; every other write that sets `open` to false also sets `message` to `null`",
    );
    expect(between?.hint).toContain(
      "this also changes what line 157 does: it also sets `message` to `null`",
    );
  });

  it("takes `as const` and a cast of a value that already fits as checked", () => {
    expect(messagesIn("Reads.tsx", "AsConst")).toEqual([
      '`status` always equals `label === null ? "idle" : "saving"`',
    ]);
  });

  it("reads falsiness from a literal's value, not its label", () => {
    // `!mode` is true for `Mode.Off = 0`: the note shows with the mode off, so `stop` changes
    // what is shown and is not a contradicting write.
    expect(messagesIn("Reads.tsx", "EnumGuard")).toEqual([]);
  });

  it("counts a setter in a shorthand property as handed out", () => {
    expect(messagesIn("Reads.tsx", "Shorthand")).toEqual([]);
  });

  it("counts a read in a dependency array as a read", () => {
    expect(messagesIn("Reads.tsx", "DeleteWatcher")).toEqual([]);
    expect(messagesIn("Reads.tsx", "DeleteNotice")).toEqual([
      'line 80 sets `hasErrors` to false and keeps `message`; every other write that sets `hasErrors` to false also sets `message` to `""`',
    ]);
  });

  it("says “not checked” for a claim that rests on a write TypeScript does not check", () => {
    expect(messagesIn("ProfileView.tsx", "ProfileView")).toEqual([
      "not checked: which combinations `hasDeleteErrors` and `deleteErrorMessage` take: line 19 sets `deleteErrorMessage` through an unchecked index",
    ]);
  });

  it("reads a state typed `unknown` from what is written to it", () => {
    expect(messagesIn("Unknown.tsx", "SaveError")).toEqual([
      "`failed` always equals `error !== null`",
    ]);
  });

  it("leaves a state typed `unknown` out when a write has no values, its setter is passed on, or a number is written beside `0`", () => {
    const prefix = (state: string) =>
      `not checked: which combinations \`${state}\` takes with the other states: `;
    expect(messagesIn("Unknown.tsx", "CaughtError")).toEqual([
      `${prefix("error")}line 31 sets it to an untyped value`,
    ]);
    expect(messagesIn("Unknown.tsx", "PassedOn")).toEqual([
      `${prefix("error")}its setter is passed on at line 48`,
    ]);
    expect(messagesIn("Unknown.tsx", "Counted")).toEqual([
      `${prefix("last")}it takes a number literal and numbers`,
    ]);
  });

  it("never reads a state typed `any` from its writes", () => {
    expect(messagesIn("Unknown.tsx", "AnyError")).toEqual([
      "not checked: which combinations `error` takes with the other states: its type is `any`",
    ]);
  });

  it("says “not checked” once for the states whose types have no values", () => {
    expect(messagesIn("Reads.tsx", "Untyped")).toEqual([
      "not checked: which combinations `first` and `second` take with the other states: their types are `any`",
    ]);
  });

  it("gives no derive fix when a setter call's argument does more than give a value", () => {
    const [lock] = run().filter((finding) => finding.message.startsWith("`isLocked`"));
    expect(lock?.kind === "problem" ? lock.fixes : undefined).toEqual([]);
  });

  it("says “not checked” when a loop's paths do not settle", () => {
    const rule = defineRule({
      kind: "file",
      meta: { ...combineStates.meta, options: {} },
      check(ctx) {
        for (const component of componentsIn(ctx.sourceFile)) {
          const found = extractComponent(ctx.types, component, 1);
          if (found?.kind === "not-checked") {
            ctx.unknown({ message: found.reason, hint: "probe", node: component });
          }
        }
      },
    });
    const probe: Plugin = {
      name: "probe",
      description: "probe",
      rules: { "convention/probe-loop": rule },
    };
    const { findings } = checkFixture(
      dir,
      [probe],
      { "probe/convention/probe-loop": "info" },
      [],
      true,
    );
    expect(
      findings
        .filter((finding) => finding.ruleId === "probe/convention/probe-loop")
        .map((finding) => `${path.basename(finding.location.file)}: ${finding.message}`),
    ).toEqual([
      "Paths.tsx: the loop at line 15 has more paths than the rule follows",
      "Paths.tsx: the loop at line 36 has more paths than the rule follows",
      "Paths.tsx: the loop at line 51 has more paths than the rule follows",
    ]);
  });

  it("is off until turned on", () => {
    const { findings } = checkWithout();
    expect(ours(findings)).toEqual([]);
  });

  it("puts a certificate the kernel accepted in each finding's evidence", () => {
    for (const finding of run()) {
      if (finding.kind !== "problem") continue;
      expect(finding.evidence).toHaveProperty("format", 1);
      expect(finding.evidence).toHaveProperty("claim.set");
    }
    const [lock] = run().filter((finding) => finding.location.file === file("AppLock.tsx"));
    expect(lock?.kind === "problem" ? lock.evidence : undefined).toMatchObject({
      tuples: [
        ["false", "undefined"],
        ["false", '""'],
        ["false", "non-empty string"],
        ["true", "undefined"],
      ],
      candidate: { kind: "union" },
    });
  });

  it('reads only the components marked with `stateward-check` under `components: "marked"`', () => {
    const marked = run(["info", { components: "marked" }]);
    expect(marked.map((finding) => finding.message)).toEqual([
      "`shown` always equals `message !== null`",
    ]);
  });

  it("reports an unknown rule id in a `stateward-check` comment", () => {
    const text = readFileSync(file("Marked.tsx"), "utf8");
    const start = text.indexOf(`// stateward-check ${RULE}`);
    const replaced = inCopy(
      dir,
      [
        {
          file: file("Marked.tsx"),
          start,
          end: start + `// stateward-check ${RULE}`.length,
          text: "// stateward-check react/convention/combine-states",
        },
      ],
      (copy) => check(copy, { [RULE]: ["info", { components: "marked" }] }),
    );
    expect(
      replaced
        .filter((finding) => finding.ruleId === "stateward/ignore")
        .map((finding) => finding.message),
    ).toContain("`react/convention/combine-states` is not a stateward rule");
    expect(ours(replaced)).toEqual([]);
  });

  it("covers every finding in a component with an ignore comment above it, and nothing else", () => {
    // In the fixture, `Notice` has the comment: it is the only component with no finding.
    const notice = readFileSync(file("Marked.tsx"), "utf8").indexOf(IGNORE);
    expect(notice).toBeGreaterThanOrEqual(0);
    expect(run().some((finding) => finding.message.includes("`visible`"))).toBe(false);
    // The comment above `Banner`'s first state covers that finding only, as it always did.
    const text = readFileSync(file("Marked.tsx"), "utf8");
    const state = text.indexOf("  const [shown, setShown]");
    const above = inCopy(
      dir,
      [{ file: file("Marked.tsx"), start: state, end: state, text: `  ${IGNORE}\n` }],
      (copy) => run("info", copy),
    );
    expect(above.some((finding) => finding.location.file.endsWith("Marked.tsx"))).toBe(false);
    expect(above).toHaveLength(expected.length - 1);
    // A comment that names another rule covers nothing of this one.
    const other = inCopy(
      dir,
      [
        {
          file: file("Marked.tsx"),
          start: notice,
          end: notice + IGNORE.length,
          text: "// stateward-ignore react/convention/index-key-on-reordered-list: rows have no state",
        },
      ],
      (copy) => check(copy, { [RULE]: "info" }),
    );
    expect(ours(other).some((finding) => finding.message.includes("`visible`"))).toBe(true);
  });

  it("gives a derive fix that compiles and keeps the reads", () => {
    const [save] = run().filter((finding) => finding.location.file === file("SaveButton.tsx"));
    const fix = save?.kind === "problem" ? save.fixes[0] : undefined;
    if (fix === undefined) throw new CombineStatesTestError("expected a fix");
    const result = inCopy(
      dir,
      fix.edits.map((edit) => ({
        file: edit.location.file,
        start: edit.location.start,
        end: edit.location.end,
        text: edit.newText,
      })),
      (copy) => ({
        text: readFileSync(path.join(copy, "SaveButton.tsx"), "utf8"),
        errors: typeErrors(copy),
      }),
    );
    expect(result.errors).toBe("");
    expect(result.text).not.toContain("setIsDisabled");
    expect(result.text).toContain("const isDisabled = disabledText !== null;");
  });

  it("gives the same findings in the same order on every run", () => {
    const first = JSON.stringify(run());
    const again = inCopy(dir, [], (copy) =>
      JSON.stringify(run("info", copy)).replaceAll(path.basename(copy), path.basename(dir)),
    );
    expect(again).toBe(first);
  });

  it("gives from the cache what a fresh run gives, the evidence included", () => {
    const parsed = parseConfig({ plugins: [react()], rules: { [RULE]: "info" } }, dir);
    if (!parsed.ok) throw new CombineStatesTestError(parsed.errors.join("\n"));
    const checker = createChecker({ config: parsed.value, cwd: dir });
    const first = ours(checker.check().findings);
    // Another file changes; the findings of the unchanged files come back as they were.
    const api = readFileSync(file("api.ts"), "utf8");
    const second = ours(
      checker.check(new Map([[file("api.ts"), `${api}\nexport const unused = 1;\n`]])).findings,
    );
    expect(second).toEqual(first);
    expect(first).toHaveLength(expected.length);
  });
});

group(`${RULE}: wording`, () => {
  /** The finding of the rule in one component of a fixture file. */
  const findingIn = (fixtureFile: string, component: string): Shown | undefined => {
    const text = readFileSync(file(fixtureFile), "utf8");
    const start = text.indexOf(`export function ${component}(`);
    const next = text.indexOf("\nexport function ", start + 1);
    const end = next < 0 ? text.length : next;
    const [found] = run().filter(
      (finding) =>
        finding.location.file === file(fixtureFile) &&
        finding.location.start > start &&
        finding.location.start < end,
    );
    return found === undefined ? undefined : shown(dir, [found])[0];
  };

  it("writes a literal as code, a kind of many values as its test, else in words", () => {
    expect(valueWords("member", ["undefined"], ["value", "undefined"])).toEqual({
      kind: "literal",
      text: "`undefined`",
    });
    expect(valueWords("member", ["value"], ["value", "undefined"])).toEqual({
      kind: "test",
      text: "`member !== undefined`",
    });
    expect(valueWords("message", ["non-empty string"], ["null", '""', "non-empty string"])).toEqual(
      { kind: "words", text: "a non-empty string" },
    );
    expect(valueWords("item", ["value"], ["value", "null", "undefined"])).toEqual({
      kind: "words",
      text: "set",
    });
  });

  it("states the row never reached, the literal that is set as the subject", () => {
    expect(findingIn("Wording.tsx", "MembersView")?.message).toBe(
      "`showRoleUpdatePanel` is never true while `memberForRoleUpdate` is `undefined`",
    );
    expect(findingIn("Paths.tsx", "IterateGenerator")?.message).toBe(
      "`busy` is never false while `result` is a non-empty string",
    );
  });

  it("says at most one of several states is set at a time", () => {
    expect(findingIn("Wording.tsx", "BubbleMenu")?.message).toBe(
      "at most one of `isNodeSelectorOpen`, `isTextAlignmentSelectorOpen` and `isColorSelectorOpen` is set at a time",
    );
  });

  it("says a computed state always equals its test, and a literal state its choice", () => {
    expect(findingIn("SaveButton.tsx", "SaveButton")?.message).toBe(
      "`isDisabled` always equals `disabledText !== null`",
    );
    expect(findingIn("Reads.tsx", "AsConst")?.message).toBe(
      '`status` always equals `label === null ? "idle" : "saving"`',
    );
  });

  it("says what a contradicting write sets and keeps, and what every other write does", () => {
    expect(findingIn("Reads.tsx", "DeleteNotice")?.message).toBe(
      'line 80 sets `hasErrors` to false and keeps `message`; every other write that sets `hasErrors` to false also sets `message` to `""`',
    );
  });

  it("lists every reached row with its code, the row kept on close among them, then the row never reached", () => {
    expect(findingIn("Wording.tsx", "MembersView")?.notes).toEqual([
      "Wording.tsx: useState(false): `showRoleUpdatePanel` false, `memberForRoleUpdate` `undefined`: the initial values",
      "Wording.tsx: setShowRoleUpdatePanel(true): `showRoleUpdatePanel` true, `memberForRoleUpdate !== undefined`: `handleManageAccess` (line 12)",
      "Wording.tsx: setShowRoleUpdatePanel(false): `showRoleUpdatePanel` false, `memberForRoleUpdate !== undefined`: `onClick` (line 23) keeps `memberForRoleUpdate`",
      "Wording.tsx: showRoleUpdatePanel: never: `showRoleUpdatePanel` true, `memberForRoleUpdate` `undefined`",
    ]);
  });

  it("says the union keeps all but the row a contradicting write makes", () => {
    const hint = findingIn("Wording.tsx", "DropZone")?.hint.split("\n") ?? [];
    expect(hint.find((line) => line.includes("// keeps"))).toBe(
      "    // keeps 4 of the 6 combinations the code reaches; changes 5 setter calls and 2 reads",
    );
  });

  it("shows the first 6 reached rows, the initial one first, and counts the rest", () => {
    const notes = findingIn("Wording.tsx", "Tabs")?.notes ?? [];
    expect(notes[0]).toBe(
      "Wording.tsx: useState(false): `a` false, `b` false, `c` false, `d` false, `e` false, `f` false, `g` false: the initial values, and 1 more place",
    );
    expect(notes.slice(6)).toEqual([
      "Wording.tsx: setG(false): and 2 more rows reached",
      "Wording.tsx: a: never: two or more of `a`, `b`, `c`, `d`, `e`, `f` and `g` set at a time",
    ]);
  });

  it("names a run that ends at a throw only when that end reaches the row", () => {
    expect(findingIn("Paths.tsx", "NoTry")?.notes).toEqual([
      "Paths.tsx: useState(false): `busy` false, `error` `null`: the initial values, and 1 more place",
      "Paths.tsx: data.items[0].name: `busy` true, `error` `null`: `start` (line 203) when `data.items[0].name` throws",
      'Paths.tsx: setError(name): `busy` true, `error` `""`: `start` (line 202)',
      "Paths.tsx: setError(name): `busy` true, `error` a non-empty string: `start` (line 202)",
      "Paths.tsx: error: never: `busy` false, `error !== null`",
    ]);
  });

  const ignore = `- or keep both on purpose: \`// stateward-ignore ${RULE}: <why>\``;

  it("one case for rows that differ only in a boolean, which becomes its field", () => {
    expect(findingIn("Wording.tsx", "MembersView")?.hint).toBe(
      [
        "one of",
        "- combine them into one state:",
        "    type RoleUpdatePanelState =",
        '      | { status: "idle" }',
        '      | { status: "memberForRoleUpdate"; showRoleUpdatePanel: boolean; memberForRoleUpdate: Member }',
        "    // keeps the 3 combinations the code reaches; changes 3 setter calls and 2 reads",
        ignore,
      ].join("\n"),
    );
  });

  it("a state of string literals is the discriminant itself", () => {
    expect(findingIn("Wording.tsx", "Upload")?.hint).toBe(
      [
        "one of",
        "- combine them into one state:",
        "    type StepState =",
        '      | { step: "idle"; result: string | null }',
        '      | { step: "saving" }',
        "    // keeps the 4 combinations the code reaches; changes 4 setter calls and 2 reads",
        ignore,
      ].join("\n"),
    );
  });

  it("shows every case up to 6, then counts the rest", () => {
    expect(findingIn("Wording.tsx", "BubbleMenu")?.hint).toBe(
      [
        "one of",
        "- combine them into one state:",
        "    type NodeSelectorOpenState =",
        '      | { status: "idle" }',
        '      | { status: "nodeSelectorOpen" }',
        '      | { status: "textAlignmentSelectorOpen" }',
        '      | { status: "colorSelectorOpen" }',
        "    // keeps the 4 combinations the code reaches; changes 12 setter calls and 3 reads",
        ignore,
      ].join("\n"),
    );
    expect(findingIn("Wording.tsx", "Tabs")?.hint.split("\n").slice(9, 11)).toEqual([
      "      // and 2 more cases",
      "    // keeps the 8 combinations the code reaches; changes 56 setter calls and 7 reads",
    ]);
  });

  it("computes a literal state with its own type, never as a boolean test", () => {
    expect(findingIn("Wording.tsx", "SamlCallback")?.hint).toBe(
      [
        "one of",
        '- combine them: hold `errorMessage` as `string | null`, `null` while `status` is `"loading"`, and compute `const status = errorMessage === null ? "loading" : "error"`',
        ignore,
      ].join("\n"),
    );
  });

  it("the hint changes the states the headline names, and no others", () => {
    const finding = findingIn("Wording.tsx", "DraftIssueBlock");
    expect(finding?.message).toBe("`moveToIssue` is never true while `issueToEdit` is `undefined`");
    expect(finding?.hint).toBe(
      [
        "one of",
        "- combine them into one state:",
        "    type MoveToIssueState =",
        '      | { status: "idle" }',
        '      | { status: "issueToEdit"; moveToIssue: boolean; issueToEdit: DraftIssue }',
        "    // keeps the 3 combinations the code reaches; changes 5 setter calls and 2 reads",
        ignore,
      ].join("\n"),
    );
  });

  it("names a type that does not resolve, and what makes it checkable", () => {
    const finding = findingIn("Wording.tsx", "IssuePeek");
    expect(finding?.message).toBe(
      "not checked: which combinations `peeked` takes with the other states: its type `TIssue` does not resolve",
    );
    expect(finding?.hint).toBe("install or generate the package that declares the type");
  });

  it("gives the number of states and the limit, never the count of combinations", () => {
    expect(findingIn("Wording.tsx", "Toolbar")?.message).toBe(
      "not checked: which combinations `s1`, `s2`, `s3` and 10 more take: 13 states have more than 4096 combinations",
    );
  });
});

function checkWithout() {
  const parsed = parseConfig({ plugins: [react()] }, dir);
  if (!parsed.ok) throw new CombineStatesTestError(parsed.errors.join("\n"));
  return createChecker({ config: parsed.value, cwd: dir }).check();
}
