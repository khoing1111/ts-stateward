import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createChecker, parseConfig } from "@stateward/core";
import { expectMessageStandard } from "@stateward/core/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { react } from "../src/index.js";

/**
 * Timers a package's types declare as globals (`declare global { function setInterval… }`), as a
 * native runtime's types do: the call is not the platform's until the config's `platform` lists
 * the package, so it is "not checked", never passed.
 */
describe("react/effect-missing-cleanup: a timer another package declares", () => {
  // Inside the package, so `react` resolves from its own node_modules.
  const dir = mkdtempSync(path.join(fileURLToPath(new URL(".", import.meta.url)), ".timers-"));

  const tsconfig = (lib: readonly string[]): void => {
    writeFileSync(
      path.join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          strict: true,
          module: "NodeNext",
          moduleResolution: "NodeNext",
          target: "ES2022",
          lib,
          jsx: "react-jsx",
          noEmit: true,
          types: ["timer-kit"],
        },
        include: ["*.tsx"],
      }),
    );
  };

  beforeAll(() => {
    const lib = path.join(dir, "node_modules", "timer-kit");
    mkdirSync(lib, { recursive: true });
    writeFileSync(
      path.join(lib, "package.json"),
      '{ "name": "timer-kit", "version": "1.0.0", "types": "index.d.ts" }\n',
    );
    writeFileSync(
      path.join(lib, "index.d.ts"),
      [
        "declare global {",
        "  function setInterval(handler: () => void, ms: number): number;",
        "  function clearInterval(handle: number): void;",
        "}",
        "export {};",
        "",
      ].join("\n"),
    );
    writeFileSync(
      path.join(dir, "Tick.tsx"),
      [
        'import { useEffect, useState } from "react";',
        "",
        "export function Tick() {",
        "  const [n, setN] = useState(0);",
        "  useEffect(() => {",
        "    setInterval(() => setN((value) => value + 1), 1000);",
        "  }, []);",
        "  return <span>{n}</span>;",
        "}",
        "",
      ].join("\n"),
    );
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function messages(platform: readonly string[]): { message: string; hint: string }[] {
    const parsed = parseConfig({ plugins: [react()], preset: "recommended", platform }, dir);
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const result = createChecker({ config: parsed.value, cwd: dir, cache: false }).check();
    const ours = result.findings.filter((one) => one.ruleId === "react/effect-missing-cleanup");
    expectMessageStandard(ours);
    return ours.map(({ message, hint }) => ({ message, hint }));
  }

  const NOT_CHECKED = {
    message:
      "not checked: whether the effect stops `setInterval(…)`: `setInterval` is declared by `timer-kit`, not the platform",
    hint: 'if `timer-kit` gives the platform\'s `setInterval`, add it to `platform` in the config: `platform: ["timer-kit"]`',
  };

  it("is not checked when only the package declares the timer, and says to add it to `platform`", () => {
    tsconfig(["ES2022"]);
    expect(messages([])).toEqual([NOT_CHECKED]);
  });

  it("is not checked when TypeScript's lib declares it too", () => {
    tsconfig(["ES2022", "DOM"]);
    expect(messages([])).toEqual([NOT_CHECKED]);
  });

  it("is checked as the platform's once `platform` lists the package", () => {
    tsconfig(["ES2022"]);
    expect(messages(["timer-kit"]).map((one) => one.message)).toEqual([
      "effect starts an interval and never clears it: it keeps running after unmount",
    ]);
  });
});

describe("react/closure-reads-stale-state and react/timer-runs-after-unmount: a timer another package declares", () => {
  const dir = mkdtempSync(path.join(fileURLToPath(new URL(".", import.meta.url)), ".timers-"));

  beforeAll(() => {
    const lib = path.join(dir, "node_modules", "timer-kit");
    mkdirSync(lib, { recursive: true });
    writeFileSync(
      path.join(lib, "package.json"),
      '{ "name": "timer-kit", "version": "1.0.0", "types": "index.d.ts" }\n',
    );
    writeFileSync(
      path.join(lib, "index.d.ts"),
      [
        "declare global {",
        "  function setInterval(handler: () => void, ms: number): number;",
        "  function setTimeout(handler: () => void, ms: number): number;",
        "  function clearInterval(handle: number): void;",
        "  function clearTimeout(handle: number): void;",
        "}",
        "export {};",
        "",
      ].join("\n"),
    );
    writeFileSync(
      path.join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          strict: true,
          module: "NodeNext",
          moduleResolution: "NodeNext",
          target: "ES2022",
          lib: ["ES2022"],
          jsx: "react-jsx",
          noEmit: true,
          types: ["timer-kit"],
        },
        include: ["*.tsx"],
      }),
    );
    writeFileSync(
      path.join(dir, "Stale.tsx"),
      [
        'import { useEffect, useState } from "react";',
        "",
        "export function Stale() {",
        "  const [n, setN] = useState(0);",
        "  useEffect(() => {",
        "    const id = setInterval(() => setN(n + 1), 1000);",
        "    return () => clearInterval(id);",
        "  }, []);",
        "  return <span>{n}</span>;",
        "}",
        "",
      ].join("\n"),
    );
    writeFileSync(
      path.join(dir, "Held.tsx"),
      [
        'import { useRef } from "react";',
        "",
        "export function Held({ onDone }: { onDone: () => void }) {",
        "  const timer = useRef<number | undefined>(undefined);",
        "  const start = () => {",
        "    timer.current = setTimeout(() => onDone(), 1000);",
        "  };",
        "  return <button onClick={start}>start</button>;",
        "}",
        "",
      ].join("\n"),
    );
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function messages(rule: string, platform: readonly string[]): string[] {
    const parsed = parseConfig({ plugins: [react()], preset: "strict", platform }, dir);
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const result = createChecker({ config: parsed.value, cwd: dir, cache: false }).check();
    const ours = result.findings.filter((one) => one.ruleId === rule);
    expectMessageStandard(ours);
    return ours.map(({ message }) => message);
  }

  it("does not read a stale state through the package's timer until `platform` lists it", () => {
    expect(messages("react/closure-reads-stale-state", [])).toEqual([
      "not checked: whether `n` is a value from an old render: `setInterval` is declared by `timer-kit`, not the platform",
    ]);
    expect(messages("react/closure-reads-stale-state", ["timer-kit"])).toEqual([
      "the interval always sets 1: `n` is the value from the first render",
    ]);
  });

  it("does not read a ref's timer from the package until `platform` lists it", () => {
    expect(messages("react/timer-runs-after-unmount", [])).toEqual([
      "not checked: whether `timer` is cleared on unmount: `setTimeout` is declared by `timer-kit`, not the platform",
    ]);
    expect(messages("react/timer-runs-after-unmount", ["timer-kit"])).toEqual([
      "`timer` can still run `onDone(…)` after `Held` unmounts",
    ]);
  });
});
