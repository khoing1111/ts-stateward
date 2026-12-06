import { describe, expect, it } from "vitest";
import { checkFactKeys, unmatchedFacts } from "../src/package-facts.js";
import type { FactTarget, PackageFactsConfig } from "../src/types.js";

/** The names each module resolves, as the type checker would (`TypeQueries.factTarget`). */
const NAMES: Readonly<Record<string, readonly string[]>> = {
  ioredis: [
    "Redis",
    "RedisCommander",
    "Redis.connect",
    "RedisCommander.get",
    "RedisCommander.hget",
  ],
};

const types = {
  factTarget: (module: string, name: string): FactTarget => {
    const names = NAMES[module];
    if (names === undefined) return { kind: "no-module" };
    return names.includes(name)
      ? { kind: "found", declarations: new Set(), throughReceiver: new Map() }
      : { kind: "no-name" };
  },
  factNames: (module: string): readonly string[] => NAMES[module] ?? [],
  mayReturnPromise: (): boolean => false,
};

describe("unmatchedFacts", () => {
  it("warns of a facts line that names nothing in its module, with the closest name it has", () => {
    expect(
      unmatchedFacts([
        checkFactKeys(
          {
            ioredis: {
              "Redis.hget": { neverRejects: true },
              "RedisCommander.get": { neverRejects: true },
              hget: { neverRejects: true },
              "Redis.conect": { neverRejects: true },
              zzzzzz: { neverRejects: true },
            },
          },
          types,
        ),
      ]).unmatched,
    ).toEqual([
      "`ioredis` has no function `Redis.hget`; did you mean `RedisCommander.hget`?",
      // A key is a name as written from the module (0041): a member's own name is not one.
      "`ioredis` has no function `hget`; did you mean `RedisCommander.hget`?",
      "`ioredis` has no function `Redis.conect`; did you mean `Redis.connect`?",
      "`ioredis` has no function `zzzzzz`",
    ]);
  });

  it("names the class of a class line that resolves to nothing, with the closest one", () => {
    expect(
      unmatchedFacts([checkFactKeys({ ioredis: { "Rediss.*": { neverRejects: true } } }, types)])
        .unmatched,
    ).toEqual(["`ioredis` has no class `Rediss`; did you mean `Redis.*`?"]);
  });

  it("says a facts line is not checked when the project's types do not load its module", () => {
    expect(
      unmatchedFacts([checkFactKeys({ missing: { anything: { neverRejects: true } } }, types)]),
    ).toEqual({
      unmatched: [],
      notChecked: [
        "not checked: whether `missing` declares `anything`: the project's types do not load `missing`",
      ],
    });
  });

  it("matches a line one project resolves, whatever the others say", () => {
    const facts: PackageFactsConfig = { ioredis: { "Redis.connect": { neverRejects: true } } };
    expect(
      unmatchedFacts([
        checkFactKeys(facts, {
          factTarget: () => ({ kind: "no-module" }),
          factNames: () => [],
          mayReturnPromise: () => false,
        }),
        checkFactKeys(facts, types),
      ]),
    ).toEqual({ unmatched: [], notChecked: [] });
  });

  it("warns of a `rejects` line only when no function it names can return a promise, and never of a `throws` line (R133)", () => {
    const facts: PackageFactsConfig = {
      kit: {
        check: { rejects: [] },
        load: { throws: ["KitError"] },
        both: { throws: [], rejects: ["KitError"] },
        "Store.*": { throws: [] },
      },
    };
    const found = (name: string, fits: readonly ("throws" | "rejects")[]) => ({
      module: "kit",
      name,
      kind: "found" as const,
      fits,
    });
    expect(
      unmatchedFacts(
        [
          [
            // Every signature returns a type that cannot be a promise.
            found("check", ["throws"]),
            // Returns a promise: it can still throw before it returns.
            found("load", ["throws", "rejects"]),
            found("both", ["throws", "rejects"]),
            found("Store.*", ["throws", "rejects"]),
          ],
        ],
        facts,
      ).unmatched,
    ).toEqual([
      "`kit`'s `check` returns no promise, so the line's `rejects` settles nothing: state what it throws in `throws`",
    ]);
  });
});
