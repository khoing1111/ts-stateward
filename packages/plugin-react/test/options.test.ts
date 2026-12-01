import { describe, expect, it } from "vitest";
import type { OptionValue } from "@stateward/core";
import { check, fixture } from "./helpers.js";

/*
 * Each option of the react pack, shown changing what its rule reports. The default of every
 * option is today's behaviour, which the rule's own tests cover.
 */

const ADDONS = ["react/effect-race"];

/** `severity: headline` of each problem of `rule` over a fixture, with the options given. */
function lines(
  name: string,
  rule: string,
  options: Readonly<Record<string, OptionValue>> = {},
): string[] {
  return check(
    fixture(name),
    { [`react/${rule}`]: ["warning", options] },
    undefined,
    ADDONS,
  ).flatMap((finding) =>
    finding.kind === "problem" && finding.ruleId === `react/${rule}`
      ? [`${finding.severity}: ${finding.message}`]
      : [],
  );
}

const count = (...args: Parameters<typeof lines>): number => lines(...args).length;

describe("react render-stability options", () => {
  it("dependency-changes-every-render: `memoProps`, `ignore` and `severities`", () => {
    expect(count("shop", "dependency-changes-every-render")).toBe(12);
    expect(count("shop", "dependency-changes-every-render", { memoProps: false })).toBe(10);
    expect(count("shop", "dependency-changes-every-render", { ignore: ["useCart"] })).toBe(6);
    const mixed = lines("shop", "dependency-changes-every-render", {
      severities: { "from-function": "info" },
    });
    expect(mixed.filter((line) => line.startsWith("info"))).toEqual([
      "info: effect runs after every render: `columns` from `getColumns(…)` is a new array each time",
      "info: `<Table>` re-renders every time: `columns` from `getColumns(…)` is a new array each time",
      "info: effect runs after every render: `columns` from `buildColumns(…)` is a new array each time",
      // `useColumns` returns what a plain function inside it builds.
      "info: effect runs after every render: `columns` from `useColumns(…)` is a new array each time",
    ]);
  });
});

describe("react effects options", () => {
  it("effect-copies-derived-value and state-copies-prop: `ignore`", () => {
    expect(count("effects", "effect-copies-derived-value", { ignore: ["fullName", "vis*"] })).toBe(
      1,
    );
    expect(count("effects", "state-copies-prop", { ignore: ["draft"] })).toBe(0);
  });

  it("effect-missing-cleanup: what counts as started, and a severity per kind", () => {
    // No method is read as a subscription by its name unless `subscribeMethods` lists it.
    expect(count("effects", "effect-missing-cleanup")).toBe(6);
    expect(
      count("effects", "effect-missing-cleanup", { subscribeMethods: ["subscribe", "on"] }),
    ).toBe(9);
    expect(count("effects", "effect-missing-cleanup", { timeouts: false })).toBe(5);
    expect(
      count("effects", "effect-missing-cleanup", {
        observers: [],
        connections: [],
        subscribeMethods: [],
      }),
    ).toBe(4);
    const mixed = lines("effects", "effect-missing-cleanup", {
      severities: { "inline-handler": "error", "missing-cleanup": "info" },
    });
    expect(mixed.filter((line) => line.startsWith("error"))).toEqual([
      "error: `resize` listener on `window` is an inline function: no cleanup can remove it",
    ]);
    expect(mixed.filter((line) => line.startsWith("info"))).toHaveLength(5);
  });

  it("effect-response-race: `notRequests` (the add-on's guesses)", () => {
    const guesses = (options: Readonly<Record<string, OptionValue>> = {}): string[] =>
      lines("latest-wins", "effect-response-race", options).filter((line) =>
        line.includes("response race"),
      );
    expect(guesses()).toHaveLength(2);
    expect(guesses({ notRequests: ["loadUser"] })).toEqual([]);
  });
});

describe("react state-updates options", () => {
  it("closure-reads-stale-state: `listenerMethods`", () => {
    // The platform's `addEventListener` always; a method such as `chat.on` only when listed.
    expect(count("state-updates", "closure-reads-stale-state")).toBe(4);
    expect(count("state-updates", "closure-reads-stale-state", { listenerMethods: ["on"] })).toBe(
      5,
    );
  });

  it("index-key-on-reordered-list: `textOnlyRows` and `ignore`", () => {
    expect(count("state-updates", "convention/index-key-on-reordered-list")).toBe(4);
    expect(
      count("state-updates", "convention/index-key-on-reordered-list", { textOnlyRows: true }),
    ).toBe(5);
    expect(
      count("state-updates", "convention/index-key-on-reordered-list", { ignore: ["todos"] }),
    ).toBe(1);
  });
});
