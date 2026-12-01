import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createChecker, parseConfig } from "@stateward/core";
import type { PackageFactsInput } from "@stateward/core";
import { expectMessageStandard } from "@stateward/core/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { react } from "../src/index.js";
import { check, fixture, shown } from "./helpers.js";

const DIR = fixture("effects-release");

describe("react/effect-missing-cleanup: the release trait", () => {
  const found = shown(DIR, check(DIR, {}, [react()])).filter(
    (finding) => finding.rule === "react/effect-missing-cleanup",
  );

  // Behaviour removed by R132: a value stated with the `Release<T>` marker (`watchFeed`).
  it("reports a value whose release trait is stated, whatever its name, and says where the trait comes from", () => {
    expect(found.map(({ at, message, hint, notes }) => ({ at, message, hint, notes }))).toEqual([
      {
        at: "connect()",
        message: "`connect(…)` returns a value that the effect never releases",
        hint: "end it in the cleanup: `return () => socket[Symbol.dispose]();`",
        notes: [
          "FeedList.tsx: connect(): `connect` returns a value released with `using` or `[Symbol.dispose]()` (its type, `Disposable`)",
        ],
      },
    ]);
  });
});

describe("react/effect-missing-cleanup: a release fact stated for other versions", () => {
  // Inside the package, so `react` resolves from its own node_modules.
  const dir = mkdtempSync(path.join(fileURLToPath(new URL(".", import.meta.url)), ".facts-"));

  beforeAll(() => {
    cpSync(path.join(DIR, "tsconfig.json"), path.join(dir, "tsconfig.json"));
    const lib = path.join(dir, "node_modules", "feed-kit");
    mkdirSync(lib, { recursive: true });
    writeFileSync(
      path.join(lib, "package.json"),
      '{ "name": "feed-kit", "version": "1.0.0", "types": "index.d.ts" }\n',
    );
    writeFileSync(
      path.join(lib, "index.d.ts"),
      "export declare function watch(onItem: () => void): () => void;\n",
    );
    writeFileSync(
      path.join(dir, "Feed.tsx"),
      [
        'import { useEffect } from "react";',
        'import { watch } from "feed-kit";',
        "",
        "export function Feed() {",
        "  useEffect(() => {",
        "    watch(() => undefined);",
        "  }, []);",
        "  return null;",
        "}",
        "",
      ].join("\n"),
    );
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function messages(facts: PackageFactsInput): string[] {
    const parsed = parseConfig({ plugins: [react()], preset: "recommended", facts }, dir);
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const result = createChecker({ config: parsed.value, cwd: dir, cache: false }).check();
    const ours = result.findings.filter((one) => one.ruleId === "react/effect-missing-cleanup");
    expectMessageStandard(ours);
    return ours.map((one) => one.message);
  }

  it("reads the fact on a version in its range, and is not checked on another", () => {
    const line = { watch: { returns: "release" as const } };
    expect(messages({ "feed-kit": { "@versions": "^1.0.0", ...line } })).toEqual([
      "`watch(…)` returns a release function that the effect never calls",
    ]);
    expect(messages({ "feed-kit": { "@versions": "^2.0.0", ...line } })).toEqual([
      "not checked: whether `watch(…)` needs a release: the facts stated for `feed-kit` are for `^2.0.0`; the project has `1.0.0`",
    ]);
  });
});

describe("react/effect-missing-cleanup: the release facts the pack ships", () => {
  it("states what Firebase, RxJS, Redux and zustand subscribe functions return", () => {
    const facts = react().facts ?? {};
    const returns = (name: string, fn: string) => facts[name]?.[fn]?.returns;
    expect(returns("firebase/firestore", "onSnapshot")).toBe("release");
    expect(returns("@firebase/firestore", "onSnapshot")).toBe("release");
    expect(returns("rxjs", "Observable.subscribe")).toEqual({ release: "unsubscribe" });
    expect(returns("redux", "Store.subscribe")).toBe("release");
    expect(returns("zustand", "StoreApi.subscribe")).toBe("release");
  });
});

describe("react/effect-missing-cleanup: the shipped facts hold for the versions their documentation states", () => {
  const dirs: string[] = [];

  /** A project on `redux` at `version` whose effect subscribes and never unsubscribes. */
  function project(version: string): string {
    const dir = mkdtempSync(path.join(fileURLToPath(new URL(".", import.meta.url)), ".shipped-"));
    dirs.push(dir);
    cpSync(path.join(DIR, "tsconfig.json"), path.join(dir, "tsconfig.json"));
    const lib = path.join(dir, "node_modules", "redux");
    mkdirSync(lib, { recursive: true });
    writeFileSync(
      path.join(lib, "package.json"),
      `{ "name": "redux", "version": "${version}", "types": "index.d.ts" }\n`,
    );
    writeFileSync(
      path.join(lib, "index.d.ts"),
      [
        "export type Unsubscribe = () => void;",
        "export interface Store { subscribe(listener: () => void): Unsubscribe; }",
        "export declare function createStore(): Store;",
        "",
      ].join("\n"),
    );
    writeFileSync(
      path.join(dir, "Counter.tsx"),
      [
        'import { useEffect } from "react";',
        'import { createStore } from "redux";',
        "",
        "const store = createStore();",
        "",
        "export function Counter() {",
        "  useEffect(() => {",
        "    store.subscribe(() => undefined);",
        "  }, []);",
        "  return null;",
        "}",
        "",
      ].join("\n"),
    );
    return dir;
  }

  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });

  function messages(dir: string): string[] {
    const parsed = parseConfig({ plugins: [react()], preset: "recommended" }, dir);
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const result = createChecker({ config: parsed.value, cwd: dir, cache: false }).check();
    const ours = result.findings.filter((one) => one.ruleId === "react/effect-missing-cleanup");
    expectMessageStandard(ours);
    return ours.map((one) => one.message);
  }

  it("reads the redux line on redux 5, and is not checked on redux 3", () => {
    expect(messages(project("5.0.1"))).toEqual([
      "`store.subscribe(…)` returns a release function that the effect never calls",
    ]);
    expect(messages(project("3.7.2"))).toEqual([
      "not checked: whether `store.subscribe(…)` needs a release: stateward's facts for `redux` were verified on `>=4.0.0 <6`; the project has `3.7.2`",
    ]);
  });
});
