import { describe, expect, it } from "vitest";
import type { RuleConfig } from "@stateward/core";
import { checkFixture } from "@stateward/core/testing";
import { react } from "../src/index.js";
import { check, fixture, shown, withCompiler, type Shown } from "./helpers.js";

const SHOP = fixture("shop");
const COMPILED = fixture("compiled");

const plugin = react();
/** Plain (non-hook) functions: their own describe below. */
const PLAIN = "Columns.tsx";
const all = (): Shown[] => shown(SHOP, check(SHOP, {}, [plugin]));
const ofRule = (rule: string): Shown[] =>
  all().filter((finding) => finding.rule === rule && finding.file !== PLAIN);

const dependencies: Shown[] = [
  {
    rule: "react/dependency-changes-every-render",
    severity: "warning",
    file: "CartBadge.tsx",
    at: "cart.onSave",
    message:
      "effect runs after every render: `cart.onSave` from `useCart()` is a new function each time",
    hint: withCompiler("wrap `onSave` in `useCallback` inside `useCart` (cart.ts:9)"),
    notes: ["cart.ts: () => api.save(items): `onSave` is created on every render of `useCart`"],
    fixes: [],
  },
  {
    rule: "react/dependency-changes-every-render",
    severity: "warning",
    file: "CartBadge.tsx",
    at: "cart.clear",
    message:
      "`useCallback` gives a new function every render: `cart.clear` from `useCart()` is a new function each time",
    hint: withCompiler("wrap `clear` in `useCallback` inside `useCart` (cart.ts:14)"),
    notes: ["cart.ts: clear: `clear` is created on every render of `useCart`"],
    fixes: [],
  },
  {
    rule: "react/dependency-changes-every-render",
    severity: "warning",
    file: "CartBadge.tsx",
    at: "cart.summary",
    message:
      "`useMemo` reruns every render: `cart.summary` from `useCart()` is a new object each time",
    hint: withCompiler("wrap `summary` in `useMemo` inside `useCart` (cart.ts:13)"),
    notes: [
      "cart.ts: { count: items.length, total: items.reduce((sum, item) => sum + item.price, 0) }: `summary` is created on every render of `useCart`",
    ],
    fixes: [],
  },
  {
    rule: "react/dependency-changes-every-render",
    severity: "warning",
    file: "CartList.tsx",
    at: "removeItem",
    message:
      "`<CartRow>` re-renders every time: `removeItem` from `useCart()` is a new function each time",
    hint: withCompiler(
      [
        "one of",
        "- wrap `removeItem` in `useCallback` inside `useCart` (cart.ts:10), listing what it reads as dependencies (a state setter needs none)",
        "- or keep the latest handler in a ref with your own hook, and name that hook in the rule's `stableHooks` option",
      ].join("\n"),
    ),
    notes: [
      "cart.ts: (id: string) => {\n    setItems((current) => current.filter((item) => item.id !== id));\n  }: `removeItem` is created on every render of `useCart`",
    ],
    fixes: [],
  },
  {
    rule: "react/dependency-changes-every-render",
    severity: "warning",
    file: "CartPage.tsx",
    at: "onSave",
    message:
      "effect runs after every render: `onSave` from `useCart()` is a new function each time",
    hint: withCompiler("wrap `onSave` in `useCallback` inside `useCart` (cart.ts:9)"),
    notes: ["cart.ts: () => api.save(items): `onSave` is created on every render of `useCart`"],
    fixes: [],
  },
  {
    rule: "react/dependency-changes-every-render",
    severity: "warning",
    file: "CheckoutPage.tsx",
    at: "save",
    message:
      "effect runs after every render: `save` from `useCheckout()` is a new function each time",
    hint: withCompiler("wrap `onSave` in `useCallback` inside `useCart` (cart.ts:9)"),
    notes: ["cart.ts: () => api.save(items): `onSave` is created on every render of `useCart`"],
    fixes: [],
  },
  {
    rule: "react/dependency-changes-every-render",
    severity: "warning",
    file: "SameFile.tsx",
    at: "toggle",
    message:
      "effect runs after every render: `toggle` from `useToggle()` is a new function each time",
    hint: withCompiler("wrap `toggle` in `useCallback` inside `useToggle` (SameFile.tsx:6)"),
    notes: [
      "SameFile.tsx: () => setOn((current) => !current): `toggle` is created on every render of `useToggle`",
    ],
    fixes: [],
  },
  {
    rule: "react/dependency-changes-every-render",
    severity: "unknown",
    file: "SettingsPage.tsx",
    at: "settings",
    message:
      "not checked: whether `settings` from `useSettings()` is new each render: `useSettings` is not a module-level function",
    hint: "declare `useSettings` as a module-level function (`function useX() { … }`), so it can be checked",
    notes: [],
    fixes: [],
  },
  {
    rule: "react/dependency-changes-every-render",
    severity: "unknown",
    file: "SettingsPage.tsx",
    at: "profile",
    message:
      "not checked: whether `profile` from `useProfile()` is new each render: `api.readProfile()` in `useProfile` is not followed",
    hint: "wrap `api.readProfile()` in `useMemo` inside `useProfile` (store.ts:20), so it can be checked",
    notes: [],
    fixes: [],
  },
  {
    rule: "react/dependency-changes-every-render",
    severity: "warning",
    file: "SignupForm.tsx",
    at: "options",
    message: "`useMemo` reruns every render: `options` from `useForm(…)` is a new object each time",
    hint: withCompiler("wrap the object in `useMemo` inside `useForm` (form.ts:12)"),
    notes: [
      "form.ts: { validateOnBlur: true, fields: Object.keys(values) }: a new object is created on every render of `useForm`",
    ],
    fixes: [],
  },
];

const plainCalls: Shown[] = [
  {
    rule: "react/dependency-changes-every-render",
    severity: "warning",
    file: "Columns.tsx",
    at: "columns",
    message:
      "effect runs after every render: `columns` from `getColumns(\u2026)` is a new array each time",
    hint: withCompiler(
      "wrap the call in `useMemo` on its inputs: `useMemo(() => getColumns(prefix), [prefix])`",
    ),
    notes: [
      'Columns.tsx: [{ key: `${prefix}-name`, title: "Name" }]: a new array is created on every call of `getColumns`',
    ],
    fixes: [],
  },
  {
    rule: "react/dependency-changes-every-render",
    severity: "warning",
    file: "Columns.tsx",
    at: "columns",
    message:
      "`<Table>` re-renders every time: `columns` from `getColumns(\u2026)` is a new array each time",
    hint: withCompiler(
      "wrap the call in `useMemo` on its inputs: `useMemo(() => getColumns(prefix), [prefix])`",
    ),
    notes: [
      'Columns.tsx: [{ key: `${prefix}-name`, title: "Name" }]: a new array is created on every call of `getColumns`',
    ],
    fixes: [],
  },
  {
    rule: "react/dependency-changes-every-render",
    severity: "warning",
    file: "Columns.tsx",
    at: "columns",
    message:
      "effect runs after every render: `columns` from `buildColumns(\u2026)` is a new array each time",
    hint: withCompiler(
      "make `options`, an argument of `buildColumns(options)`, stable first, then wrap the call in `useMemo`: it is new every render too",
    ),
    notes: [
      'Columns.tsx: [{ key: `${options.prefix}-name`, title: "Name" }]: a new array is created on every call of `buildColumns`',
    ],
    fixes: [],
  },
  {
    rule: "react/dependency-changes-every-render",
    severity: "warning",
    file: "Columns.tsx",
    at: "columns",
    message:
      "effect runs after every render: `columns` from `useColumns(\u2026)` is a new array each time",
    hint: withCompiler(
      "wrap the call in `useMemo` inside `useColumns` (Columns.tsx:39), on its inputs: `useMemo(() => getColumns(prefix), [prefix])`",
    ),
    notes: [
      "Columns.tsx: getColumns(prefix): `getColumns(prefix)` makes it anew on every render of `useColumns`",
      'Columns.tsx: [{ key: `${prefix}-name`, title: "Name" }]: a new array is created on every call of `getColumns`',
    ],
    fixes: [],
  },
];

describe("react/dependency-changes-every-render: a cart hook, a checkout hook, a form hook and a factory-made hook", () => {
  it("reports each dependency and memo prop a hook makes anew, in this file or another, with where it is created", () => {
    expect(ofRule("react/dependency-changes-every-render")).toEqual(dependencies);
  });

  it("says nothing of memoized values, setters, primitives and packages' hooks", () => {
    const files = new Set(
      ofRule("react/dependency-changes-every-render").map((finding) => finding.file),
    );
    expect([...files].sort()).toEqual([
      "CartBadge.tsx",
      "CartList.tsx",
      "CartPage.tsx",
      "CheckoutPage.tsx",
      "SameFile.tsx",
      "SettingsPage.tsx",
      "SignupForm.tsx",
    ]);
    const at = ofRule("react/dependency-changes-every-render").map((finding) => finding.at);
    for (const stable of [
      "items",
      "addItem",
      "count",
      "rules",
      "setField",
      "values",
      "values.email",
    ]) {
      expect(at).not.toContain(stable);
    }
  });
});

describe("react: a hook a package makes at module level", () => {
  it("is the package's: no finding, not even unknown (`create<S>()(…)`, `useSelector.withTypes<S>()`)", () => {
    expect(all().filter((finding) => finding.file === "StoreKitPage.tsx")).toEqual([]);
  });
});

describe("react: a value a plain (non-hook) function returns", () => {
  it("is memoized at the call, in the component or in the hook that calls it, never inside the function", () => {
    expect(all().filter((finding) => finding.file === PLAIN)).toEqual(plainCalls);
  });
});

describe("react: the React Compiler", () => {
  it("is not guessed from a dependency on babel-plugin-react-compiler", () => {
    const found = check(COMPILED, {}, [plugin]).filter(
      (finding) => finding.ruleId === "react/dependency-changes-every-render",
    );
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((finding) => finding.hint.endsWith("set `reactCompiler: true`"))).toBe(true);
  });

  it("keeps dependency-changes-every-render silent when the config says the compiler builds the project", () => {
    const rules: Record<string, RuleConfig> = {
      "react/dependency-changes-every-render": ["warning", { reactCompiler: true }],
    };
    expect(
      check(COMPILED, rules, [plugin]).filter(
        (finding) => finding.ruleId === "react/dependency-changes-every-render",
      ),
    ).toEqual([]);
  });
});

describe("react: findings", () => {
  it("are warnings, and the same in the same order on a second run", () => {
    const first = checkFixture(SHOP, [react()]).findings;
    expect(checkFixture(SHOP, [react()]).findings).toEqual(first);
    expect(
      first.filter((finding) => finding.kind === "problem").every((f) => f.severity === "warning"),
    ).toBe(true);
  });

  it("are unknown, never a warning, for a hook stateward cannot read", () => {
    expect(
      checkFixture(SHOP, [plugin])
        .findings.filter((finding) => finding.kind === "unknown")
        .map((finding) => finding.message),
    ).toEqual([
      "not checked: whether `settings` from `useSettings()` is new each render: `useSettings` is not a module-level function",
      "not checked: whether `profile` from `useProfile()` is new each render: `api.readProfile()` in `useProfile` is not followed",
    ]);
  });
});
