import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChecker, parseConfig } from "@stateward/core";
import type { PackageFactsInput } from "@stateward/core";
import { errors } from "../src/index.js";
import { fixture } from "./helpers.js";

/**
 * A `facts` key at three grains (R128): one function (`"Store.save"`), every method of a class
 * (`"Store.*"`, with the methods it inherits when called on a `Store`), and every function and
 * method the module's own package declares for what it exports (`"*"`). The most specific line
 * wins whole.
 */
let project = "";

beforeAll(() => {
  const base = mkdtempSync(path.join(tmpdir(), "stateward-fact-grains-"));
  project = path.join(base, "app");
  const source = fixture("fact-grains");
  cpSync(source, project, { recursive: true });
  cpSync(path.join(source, "packages"), path.join(project, "node_modules"), { recursive: true });
  rmSync(path.join(project, "packages"), { recursive: true, force: true });
});

afterAll(() => {
  rmSync(path.dirname(project), { recursive: true, force: true });
});

const FUNCTIONS = [
  "useSave",
  "useFind",
  "usePush",
  "useHelper",
  "useBase",
  "useSend",
  "useOn",
] as const;

/** What the hover says each function of the fixture throws, with these facts. */
function hovers(facts: PackageFactsInput): Record<string, string> {
  const parsed = parseConfig({ preset: "recommended", plugins: [errors()], facts }, project);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  const checker = createChecker({ config: parsed.value, cwd: project, cache: false });
  checker.check();
  const file = path.join(project, "src", "app.ts");
  const text = readFileSync(file, "utf8");
  const said: Record<string, string> = {};
  for (const name of FUNCTIONS) {
    const at = text.indexOf(`function ${name}`) + "function ".length;
    said[name] = checker.hover(file, at).join("\n\n");
  }
  return said;
}

const NOT_STATED = (fn: string, at = "grain-lib 4.1.0") =>
  `throws: others not known (from ${fn}: ${at}: its errors are not stated)`;

/** `wrap-lib`'s `Wrap` extends `Emitter` of another package, `emit-lib`, and adds `send`. */
const WRAP_NOT_STATED = {
  useSend: NOT_STATED("wrap.send", "wrap-lib 3.0.0"),
  useOn: NOT_STATED("wrap.on", "wrap-lib 3.0.0"),
};

describe("facts at the class and package grains", () => {
  it("a class line applies to each of its methods, the inherited ones too, and to no other class", () => {
    expect(hovers({ "grain-lib": { "Store.*": { throws: ["StoreError"] } } })).toEqual({
      useSave: "throws: StoreError (grain-lib 4.1.0: config)",
      useFind: "throws: StoreError (grain-lib 4.1.0: config)",
      usePush: NOT_STATED("queue.push"),
      useHelper: NOT_STATED("helper"),
      // `find` is `Base`'s: called on a plain `Base`, it is no method of a `Store`.
      useBase: NOT_STATED("base.find"),
      ...WRAP_NOT_STATED,
    });
  });

  it("a package line applies to every function and method the module exports", () => {
    expect(hovers({ "grain-lib": { "*": { throws: ["LibError"] } } })).toEqual({
      useSave: "throws: LibError (grain-lib 4.1.0: config)",
      useFind: "throws: LibError (grain-lib 4.1.0: config)",
      usePush: "throws: LibError (grain-lib 4.1.0: config)",
      useHelper: "throws: LibError (grain-lib 4.1.0: config)",
      useBase: "throws: LibError (grain-lib 4.1.0: config)",
      ...WRAP_NOT_STATED,
    });
  });

  it("a package line states the members its own package declares, never one of another package", () => {
    expect(hovers({ "wrap-lib": { "*": { throws: ["LibError"] } } })).toMatchObject({
      useSend: "throws: LibError (wrap-lib 3.0.0: config)",
      // `on` is `Emitter`'s, declared by `emit-lib`: `wrap-lib`'s line does not state it.
      useOn: NOT_STATED("wrap.on", "wrap-lib 3.0.0"),
    });
  });

  it("the most specific line wins whole: function, then class, then package, in any order", () => {
    const facts: PackageFactsInput = {
      "grain-lib": {
        "*": { throws: ["LibError"] },
        "Store.*": { throws: ["StoreError"] },
        "Store.save": { throws: [] },
      },
    };
    expect(hovers(facts)).toEqual({
      // The function's line replaces the class's: no `StoreError` merged in.
      useSave: "throws nothing known",
      useFind: "throws: StoreError (grain-lib 4.1.0: config)",
      usePush: "throws: LibError (grain-lib 4.1.0: config)",
      useHelper: "throws: LibError (grain-lib 4.1.0: config)",
      useBase: "throws: LibError (grain-lib 4.1.0: config)",
      ...WRAP_NOT_STATED,
    });
  });

  it("a package's lines for other versions leave every grain not checked", () => {
    const said = hovers({
      "grain-lib": { "@versions": "^5.0.0", "Store.*": { throws: ["StoreError"] } },
    });
    expect(said.useSave).toBe(
      "throws: others not known (from store.save: the facts stated for `grain-lib` are for `^5.0.0`; the project has `4.1.0`)",
    );
    expect(said.usePush).toBe(NOT_STATED("queue.push"));
  });
});
