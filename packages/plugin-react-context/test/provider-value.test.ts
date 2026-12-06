import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { createChecker, parseConfig, type Finding, type RuleConfig } from "@stateward/core";
import { checkFixture, expectMessageStandard } from "@stateward/core/testing";
import { reactContext } from "../src/index.js";

const RULE = "react-context/provider-value-changes-every-render";

function fixture(name: string): string {
  return fileURLToPath(new URL(`./fixtures/provider-value/${name}`, import.meta.url));
}

/** The rule's findings over a fixture, each held to the message standard. */
function check(dir: string, rules: Record<string, RuleConfig> = {}): readonly Finding[] {
  const { findings } = checkFixture(dir, [reactContext()], rules);
  expectMessageStandard(findings);
  return findings.filter((finding) => finding.ruleId === RULE);
}

/**
 * The places `stateward guarantees` lists as not checked for a stated context, by their reason,
 * from a full check of `dir`.
 */
function uncheckedReasons(dir: string, name: string): string[] {
  const parsed = parseConfig({ plugins: [reactContext()], preset: "recommended" }, dir);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  const checker = createChecker({ config: parsed.value, cwd: dir, cache: false });
  checker.check();
  return checker
    .guarantees()
    .filter((one) => one.name === name)
    .flatMap((one) => (one.unchecked ?? []).map((place) => place.reason));
}

/** The parts of a finding a message test compares. */
export type Shown = {
  rule: string;
  severity: string;
  file: string;
  /** The code the finding points at. */
  at: string;
  message: string;
  hint: string;
  notes: string[];
  fixes: string[];
};

const read = (file: string): string => readFileSync(file, "utf8");

export function shown(dir: string, findings: readonly Finding[]): Shown[] {
  const relative = (file: string): string => path.relative(dir, file).split(path.sep).join("/");
  return findings.map((finding) => ({
    rule: finding.ruleId,
    severity: finding.kind === "problem" ? finding.severity : finding.kind,
    file: relative(finding.location.file),
    at: read(finding.location.file).slice(finding.location.start, finding.location.end),
    message: finding.message,
    hint: finding.hint,
    notes:
      finding.kind === "problem"
        ? finding.related.map(
            (related) =>
              `${relative(related.location.file)}: ${read(related.location.file).slice(related.location.start, related.location.end)}: ${related.message}`,
          )
        : [],
    fixes:
      finding.kind === "problem"
        ? finding.fixes.map((fix) =>
            fix.edits
              .map(
                (edit) =>
                  `${relative(edit.location.file)}@${String(edit.location.start)}: ${edit.newText}`,
              )
              .join(" | "),
          )
        : [],
  }));
}

const PLAIN: Shown[] = [
  {
    rule: "react-context/provider-value-changes-every-render",
    severity: "warning",
    file: "ThemeProvider.tsx",
    at: "{ theme, setTheme }",
    message: "`ThemeContext` value is a new object every render: all its readers re-render",
    hint: "wrap it in `useMemo` and pass that:\n    const themeValue = useMemo(() => ({ theme, setTheme }), [theme, setTheme]);",
    notes: [],
    fixes: [],
  },
  {
    rule: "react-context/provider-value-changes-every-render",
    severity: "warning",
    file: "ThemeProvider.tsx",
    at: "user",
    message: "`UserContext` value is a new object every render: all its readers re-render",
    hint: "wrap `user` in `useMemo` where it is created (line 18)",
    notes: ["ThemeProvider.tsx: { name }: `user` is created on every render"],
    fixes: [],
  },
  {
    rule: "react-context/provider-value-changes-every-render",
    severity: "warning",
    file: "ThemeProvider.tsx",
    at: "[locale, setLocale]",
    message: "`LocaleContext` value is a new array every render: all its readers re-render",
    hint: "wrap it in `useMemo` and pass that:\n    const localeValue = useMemo(() => [locale, setLocale], [locale, setLocale]);",
    notes: [],
    fixes: [],
  },
  {
    rule: "react-context/provider-value-changes-every-render",
    severity: "warning",
    file: "ThemeProvider.tsx",
    at: "() => onSave()",
    message: "`SaveContext` value is a new function every render: all its readers re-render",
    hint: "wrap it in `useCallback` and pass that:\n    const saveValue = useCallback(() => onSave(), [onSave]);",
    notes: [],
    fixes: [],
  },
  {
    rule: "react-context/provider-value-changes-every-render",
    severity: "warning",
    file: "ThemeProvider.tsx",
    at: "{ id, index }",
    message: "`ItemContext` value is a new object every render: all its readers re-render",
    hint: "extract the item into a component (e.g. `<ItemProvider id={id} index={index}>`) and memoize the value there",
    notes: [],
    fixes: [],
  },
  {
    rule: "react-context/provider-value-changes-every-render",
    severity: "warning",
    file: "ThemeProvider.tsx",
    at: "item",
    message: "`ItemContext` value is a new object every render: all its readers re-render",
    hint: "extract the item into a component (e.g. `<ItemProvider id={id} index={index}>`) and memoize the value there",
    notes: ["ThemeProvider.tsx: { id, index }: `item` is created on every render"],
    fixes: [],
  },
  // an input is new every render, so the fix names it first and writes no `useMemo`.
  {
    rule: "react-context/provider-value-changes-every-render",
    severity: "warning",
    file: "ThemeProvider.tsx",
    at: "{ theme, toggle }",
    message: "`ToggleContext` value is a new object every render: all its readers re-render",
    hint: "stabilise `toggle` first (`useCallback` where it is created, line 74): it is new every render, so a memo of the value would be new too",
    notes: ["ThemeProvider.tsx: toggle: `toggle` is created on every render"],
    fixes: [],
  },
  {
    rule: "react-context/provider-value-changes-every-render",
    severity: "warning",
    file: "ThemeProvider.tsx",
    at: "toolbar",
    message: "`ToggleContext` value is a new object every render: all its readers re-render",
    hint: "stabilise `toggle` and `reset` first (`useCallback`, lines 83, 84): they are new every render, so a memo of the value would be new too",
    notes: [
      "ThemeProvider.tsx: { theme, toggle: () => toggle(), reset }: `toolbar` is created on every render",
      'ThemeProvider.tsx: () => setTheme(theme === "light" ? "dark" : "light"): `toggle` is created on every render',
      'ThemeProvider.tsx: () => setTheme("light"): `reset` is created on every render',
    ],
    fixes: [],
  },
  // real-world corpus: a rest parameter is new every render, so the memo depends on what is read from it.
  {
    rule: "react-context/provider-value-changes-every-render",
    severity: "warning",
    file: "ThemeProvider.tsx",
    at: "{ name: props.name }",
    message: "`FieldContext` value is a new object every render: all its readers re-render",
    hint: "wrap it in `useMemo` and pass that:\n    const fieldValue = useMemo(() => ({ name: props.name }), [props.name]);",
    notes: [],
    fixes: [],
  },
];

const STATED_NOTE =
  "Actions.tsx: ActionsContext: Context<Actions> & Stable = createContext<Actions>(MODULE_ACTIONS): `ActionsContext` is stated `Stable`: its value never changes";

// Not reported: `useMemo` over `dispatch`, `dispatch` itself, a module constant, and
// `useCallback`s over a setter. The last finding is an unstated context: a warning, as before.
const STABLE: Shown[] = [
  {
    rule: "react-context/provider-value-changes-every-render",
    severity: "error",
    file: "Actions.tsx",
    at: "{ add: (item) => setItems([item]), clear: () => setItems([]) }",
    message: "`ActionsContext` is stated `Stable`, but its value is a new object every render",
    hint: "one of\n- wrap it in `useMemo` with dependencies that never change (a setter, a `dispatch`, a ref)\n- or remove `Stable` from the type of `ActionsContext`, if its value is meant to change",
    notes: [STATED_NOTE],
    fixes: [],
  },
  {
    rule: "react-context/provider-value-changes-every-render",
    severity: "error",
    file: "Actions.tsx",
    at: "actions",
    message: "`ActionsContext` is stated `Stable`, but its value changes when `items` changes",
    hint: "one of\n- build the value only from what never changes (setters, a `dispatch`, refs, module constants), and give `items` to readers through another context\n- or remove `Stable` from the type of `ActionsContext`, if its value is meant to change",
    notes: ["Actions.tsx: items: `items` is state: it changes when it is set", STATED_NOTE],
    fixes: [],
  },
  {
    rule: "react-context/provider-value-changes-every-render",
    severity: "error",
    file: "Actions.tsx",
    at: "actions",
    message: "`ActionsContext` is stated `Stable`, but its value changes when `onAdd` changes",
    hint: "one of\n- build the value only from what never changes (setters, a `dispatch`, refs, module constants), and give `onAdd` to readers through another context\n- or remove `Stable` from the type of `ActionsContext`, if its value is meant to change",
    notes: ["Actions.tsx: onAdd: `onAdd` is a prop: the parent can pass a new one", STATED_NOTE],
    fixes: [],
  },
  {
    rule: "react-context/provider-value-changes-every-render",
    severity: "warning",
    file: "Actions.tsx",
    at: "{ add: noop, clear: noop }",
    message: "`PlainContext` value is a new object every render: all its readers re-render",
    hint: "wrap it in `useMemo` and pass that:\n    const plainValue = useMemo(() => ({ add: noop, clear: noop }), []);",
    notes: [],
    fixes: [],
  },
];

const STORE_NOTE =
  "Store.tsx: StoreContext: Context<Store | null> & Stable = createContext<Store | null>(null): `StoreContext` is stated `Stable`: its value never changes";

/** State whose setter is read: by a call (`UsedSetter`) or through the rest of the tuple. */
const STORE_STATE: Shown = {
  rule: "react-context/provider-value-changes-every-render",
  severity: "error",
  file: "Store.tsx",
  at: "store",
  message: "`StoreContext` is stated `Stable`, but its value changes when `store` changes",
  hint: "one of\n- build the value only from what never changes (setters, a `dispatch`, refs, module constants), and give `store` to readers through another context\n- or remove `Stable` from the type of `StoreContext`, if its value is meant to change",
  notes: ["Store.tsx: store: `store` is state: it changes when it is set", STORE_NOTE],
  fixes: [],
};

// Not reported: state with no setter taken, a setter bound and never read, a reducer with no
// `dispatch` taken. `ref.current` changes, as before.
const STORE: Shown[] = [
  STORE_STATE,
  STORE_STATE,
  {
    rule: "react-context/provider-value-changes-every-render",
    severity: "error",
    file: "Store.tsx",
    at: "ref.current",
    message: "`StoreContext` is stated `Stable`, but its value changes when `ref.current` changes",
    hint: "one of\n- build the value only from what never changes (setters, a `dispatch`, refs, module constants), and give `ref.current` to readers through another context\n- or remove `Stable` from the type of `StoreContext`, if its value is meant to change",
    notes: [STORE_NOTE],
    fixes: [],
  },
];

/**
 * A finding as the rule gives it: a value that is new each render also names the React Compiler's
 * way (`reactCompiler: true`); a context stated `Stable` is proven from the code, so its findings
 * do not.
 */
function withCompiler(finding: Shown): Shown {
  if (finding.message.includes("is stated `Stable`")) return finding;
  const way = "- or, if the React Compiler compiles this file, set `reactCompiler: true`";
  const hint = finding.hint.startsWith("one of\n")
    ? `${finding.hint}\n${way}`
    : `one of\n- ${finding.hint}\n${way}`;
  return { ...finding, hint };
}

describe("react-context/provider-value-changes-every-render", () => {
  it("reports an inline or local value given to a Provider, with the memoized code to write", () => {
    const dir = fixture("plain");
    expect(shown(dir, check(dir))).toEqual(PLAIN.map(withCompiler));
  });

  it("`ignore`: a context named there is not reported", () => {
    const dir = fixture("plain");
    const options = { ignore: ["ItemContext", "Theme*", "Toggle*", "Field*"] };
    expect(check(dir, { [RULE]: ["warning", options] })).toHaveLength(3);
  });

  it("holds a context stated Stable to a value that never changes: anything else is an error", () => {
    const dir = fixture("stable");
    expect(shown(dir, check(dir))).toEqual([...STABLE, ...STORE].map(withCompiler));
  });

  it("leaves the result of a hook of the project not checked, never an error (Q25)", () => {
    const stable = fixture("stable");
    const dir = mkdtempSync(path.join(fileURLToPath(new URL(".", import.meta.url)), ".hook-"));
    try {
      cpSync(path.join(stable, "tsconfig.json"), path.join(dir, "tsconfig.json"));
      cpSync(path.join(stable, "guarantees.ts"), path.join(dir, "guarantees.ts"));
      writeFileSync(
        path.join(dir, "Actions.tsx"),
        [
          'import { createContext, useState, type Context, type ReactNode } from "react";',
          'import type { Stable } from "./guarantees.js";',
          "",
          "type Actions = { add: (item: string) => void };",
          "export const ActionsContext: Context<Actions | null> & Stable = createContext<Actions | null>(null);",
          "",
          "function useActions(): Actions {",
          "  const [actions] = useState<Actions>(() => ({ add: () => undefined }));",
          "  return actions;",
          "}",
          "",
          "export function ActionsProvider({ children }: { children: ReactNode }) {",
          "  return <ActionsContext.Provider value={useActions()}>{children}</ActionsContext.Provider>;",
          "}",
          "",
        ].join("\n"),
      );
      expect(check(dir)).toEqual([]);
      expect(uncheckedReasons(dir, "ActionsContext")).toEqual([
        "`useActions()` is a hook of the project whose result is not followed: build the value in the Provider's component from setters, a `dispatch`, refs, module constants, or `useMemo` over them",
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reads the React Compiler from the config, never from package.json; a context stated Stable is proven from the code", () => {
    const dir = fixture("compiled");
    const messages = (rules: Record<string, RuleConfig> = {}): string[][] =>
      shown(dir, check(dir, rules)).map((finding) => [finding.file, finding.message]);
    // The fixture's package.json depends on babel-plugin-react-compiler: that says nothing.
    expect(messages().map(([file]) => file)).toContain("ThemeProvider.tsx");
    expect(messages({ [RULE]: ["error", { reactCompiler: true }] })).toEqual([
      [
        "Stable.tsx",
        "`ActionsContext` is stated `Stable`, but its value is a new object every render",
      ],
      [
        "Stable.tsx",
        "`ActionsContext` is stated `Stable`, but its value is a new object every render",
      ],
    ]);
  });
});

describe("react-context/provider-value-changes-every-render: what a package's documentation states", () => {
  const dirs: string[] = [];

  /** A project on react-redux at `version` whose Provider of a stated `Stable` context gives `dispatch`. */
  function project(version: string): string {
    const stable = fixture("stable");
    const dir = mkdtempSync(path.join(fileURLToPath(new URL(".", import.meta.url)), ".redux-"));
    dirs.push(dir);
    cpSync(path.join(stable, "tsconfig.json"), path.join(dir, "tsconfig.json"));
    cpSync(path.join(stable, "guarantees.ts"), path.join(dir, "guarantees.ts"));
    const lib = path.join(dir, "node_modules", "react-redux");
    mkdirSync(lib, { recursive: true });
    writeFileSync(
      path.join(lib, "package.json"),
      `{ "name": "react-redux", "version": "${version}", "types": "index.d.ts" }\n`,
    );
    writeFileSync(
      path.join(lib, "index.d.ts"),
      "export declare function useDispatch(): (action: { type: string }) => void;\n",
    );
    writeFileSync(
      path.join(dir, "Actions.tsx"),
      [
        'import { createContext, type Context, type ReactNode } from "react";',
        'import { useDispatch } from "react-redux";',
        'import type { Stable } from "./guarantees.js";',
        "",
        "type Dispatch = (action: { type: string }) => void;",
        "export const DispatchContext: Context<Dispatch | null> & Stable = createContext<Dispatch | null>(null);",
        "",
        "export function DispatchProvider({ children }: { children: ReactNode }) {",
        "  const dispatch = useDispatch();",
        "  return <DispatchContext value={dispatch}>{children}</DispatchContext>;",
        "}",
        "",
      ].join("\n"),
    );
    return dir;
  }

  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });

  it("takes `useDispatch()` as stable on the react-redux versions whose documentation says so; on any other it is not checked, never an error (Q25)", () => {
    const documented = project("9.1.2");
    expect(check(documented)).toEqual([]);
    expect(uncheckedReasons(documented, "DispatchContext")).toEqual([]);
    const older = project("6.0.1");
    expect(check(older)).toEqual([]);
    expect(uncheckedReasons(older, "DispatchContext")).toEqual([
      "`useDispatch()` is a package's hook whose documentation does not say it keeps its identity: build the value in the Provider's component from setters, a `dispatch`, refs, module constants, or `useMemo` over them",
    ]);
  });
});
