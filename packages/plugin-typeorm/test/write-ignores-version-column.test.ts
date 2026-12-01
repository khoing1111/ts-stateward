import { describe, expect, it } from "vitest";
import { check, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

function findings(name: string): Shown[] {
  return shown(check(name, "write-ignores-version-column"));
}

const SAVE = "`save(order)` ignores `@VersionColumn`, so a stale `order` overwrites newer changes";
const SAVE_FIX =
  'update with the version in the condition: `.where("version = :version", { version })`, and treat 0 affected rows as a conflict; or load it with `lock: { mode: "pessimistic_write" }` in a transaction';
const DTO_FIX =
  '`dto.version` is never compared: update with `.andWhere("version = :version", { version: dto.version })` and treat 0 affected rows as a conflict';
const UPDATE = "`update(…)` on `Order` has no version condition, so it overwrites newer changes";
const UPDATE_FIX =
  'add the version to the condition: `.where("version = :version", { version })`, and treat 0 affected rows as a conflict';
const STATED =
  'update it with the version in the condition: `.andWhere("version = :version", { version })`, and treat 0 affected rows as a conflict';

function problem(at: string, message: string, hint: string): Shown {
  return { kind: "problem", file: "orders.ts", at, message, hint };
}

function unknown(at: string, message: string, hint: string): Shown {
  return { kind: "unknown", file: "orders.ts", at, message: `not checked: ${message}`, hint };
}

describe("typeorm/write-ignores-version-column: reported", () => {
  it("reports saves of loaded, changed entities and updates without a version condition", () => {
    expect(findings("version-flagged")).toEqual([
      problem("save", SAVE, SAVE_FIX),
      problem("save", SAVE, SAVE_FIX),
      problem("save", SAVE, SAVE_FIX),
      problem("save", SAVE, DTO_FIX),
      problem("save", SAVE, DTO_FIX),
      problem("save", SAVE, SAVE_FIX),
      problem("update", UPDATE, UPDATE_FIX),
      problem("update", UPDATE, UPDATE_FIX),
      problem("update", UPDATE, UPDATE_FIX),
      problem("save", SAVE, SAVE_FIX),
      problem("update", UPDATE, UPDATE_FIX),
      problem("save", SAVE, SAVE_FIX),
    ]);
  });

  it("points at the load that has no version check, or whose optimistic lock checks it only there", () => {
    const found = check("version-flagged", "write-ignores-version-column");
    const related = (one: (typeof found)[number] | undefined): string[] =>
      one?.kind === "problem" ? one.related.map((r) => r.message) : [];
    expect(related(found[0])).toEqual(["`order` is loaded without a version check"]);
    expect(related(found.at(-1))).toEqual([
      "`order` is loaded with an optimistic lock, which compares the version only here",
    ]);
  });
});

describe("typeorm/write-ignores-version-column: not reported", () => {
  it("accepts locked loads, a compared version, new entities, unversioned entities and versioned conditions", () => {
    expect(findings("version-correct")).toEqual([]);
  });
});

describe("typeorm/write-ignores-version-column: not checked", () => {
  it("says how to state an entity from another function, a call that may change it, and unread conditions", () => {
    expect(findings("version-unread")).toEqual([
      unknown(
        "save",
        "whether `save(order)` overwrites newer changes: `order` comes from another function",
        STATED,
      ),
      unknown(
        "save",
        "whether `save(order)` overwrites newer changes: `order` is passed to `change`, which may change it",
        SAVE_FIX,
      ),
      unknown(
        "save",
        "whether `save(order)` overwrites newer changes: `order` is passed to `adjust`, which may change it",
        SAVE_FIX,
      ),
      unknown(
        "update",
        "whether `update(…)` on `Order` compares the version: its condition is built outside the call",
        "write the condition as an object literal that includes `version`",
      ),
      unknown(
        "update",
        "whether `update(…)` on `Order` compares the version: a condition is not a string literal",
        'write the version condition in the chain: `.andWhere("version = :version", { version })`',
      ),
    ]);
  });
});
