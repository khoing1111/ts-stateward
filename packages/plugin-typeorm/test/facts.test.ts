import { describe, expect, it } from "vitest";
import { CLASSES, DRIVERS, LOCKS, METHODS, VERSION_RULES, methodFact } from "../src/facts.js";

describe("the TypeORM facts table", () => {
  it("cites evidence for every class, method, driver, lock and version rule", () => {
    const entries = [
      ...Object.values(CLASSES),
      ...Object.values(METHODS).flatMap((methods) => Object.values(methods)),
      ...Object.values(DRIVERS),
      ...Object.values(LOCKS),
      ...Object.values(VERSION_RULES),
    ];
    expect(entries.filter((entry) => entry.evidence.trim() === "")).toEqual([]);
  });

  it("holds MongoDB's repository and manager as not relational", () => {
    expect([CLASSES.MongoRepository?.relational, CLASSES.MongoEntityManager?.relational]).toEqual([
      false,
      false,
    ]);
    expect(DRIVERS.mongodb?.relational).toBe(false);
  });

  it("gives no fact for a method it does not hold: such a call is not checked, never a write", () => {
    expect(methodFact("Repository", "findSomethingNew")).toBeUndefined();
    expect(methodFact("NotAClass", "find")).toBeUndefined();
    expect(methodFact("Repository", "findOneBy")).toMatchObject({
      effect: "load",
      returns: "entity",
      argument: { index: 0, holds: "where" },
    });
  });

  it("does not count the optimistic lock as keeping a row: it compares the version at the load only", () => {
    expect(LOCKS.optimistic).toMatchObject({ heldForWrite: false, blocksConcurrentSave: false });
    expect(LOCKS.pessimistic_write).toMatchObject({
      heldForWrite: true,
      blocksConcurrentSave: true,
    });
  });
});
