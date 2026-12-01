import { describe, expect, it } from "vitest";
import ts from "@stateward/core/typescript";
import { textIsSelect, uniqueSetsIn } from "../src/sql.js";
import type { Piece } from "../src/sql.js";

/** The pieces of SQL written with `§` for each slot: `"WHERE id = §"` has one slot. */
function pieces(sql: string): Piece[] {
  const node = ts.factory.createIdentifier("value");
  return sql.split("§").flatMap((text, index): Piece[] =>
    index === 0
      ? [{ kind: "text", text }]
      : [
          { kind: "slot", node },
          { kind: "text", text },
        ],
  );
}

describe("the SQL tokenizer: whether a statement only reads", () => {
  it("reads a SELECT, a CTE that selects and a locking read as reads", () => {
    expect(textIsSelect(pieces("SELECT id FROM t"))).toBe(true);
    expect(textIsSelect(pieces("  (SELECT id FROM t)"))).toBe(true);
    expect(textIsSelect(pieces("WITH a AS (SELECT 1) SELECT * FROM a"))).toBe(true);
    expect(textIsSelect(pieces("SELECT id FROM t FOR UPDATE"))).toBe(true);
    expect(textIsSelect(pieces("SELECT id FROM t FOR NO KEY UPDATE"))).toBe(true);
    expect(textIsSelect(pieces("-- the list\nSELECT id FROM t"))).toBe(true);
  });

  it("reads a write, a data-changing CTE and a second statement that writes as writes", () => {
    expect(textIsSelect(pieces("UPDATE t SET a = 1"))).toBe(false);
    expect(textIsSelect(pieces("WITH d AS (DELETE FROM t RETURNING id) SELECT * FROM d"))).toBe(
      false,
    );
    expect(textIsSelect(pieces("SELECT 1; DELETE FROM t"))).toBe(false);
    expect(textIsSelect(pieces("SELECT 'update' FROM t"))).toBe(true);
    expect(textIsSelect(pieces("SELECT * INTO backup FROM t"))).toBe(false);
  });

  it("does not read SQL that starts with a slot", () => {
    expect(textIsSelect(pieces("§ FROM t"))).toBe("unread");
    expect(textIsSelect(pieces(""))).toBe("unread");
  });
});

describe("the SQL tokenizer: the unique sets a migration creates", () => {
  it("reads unique indexes, constraints and columns, past comments and quotes", () => {
    expect(
      uniqueSetsIn(
        '/* users */ CREATE UNIQUE INDEX CONCURRENTLY "IDX" ON ONLY "public"."users" USING btree ("tenant_id", "email" DESC)',
      ),
    ).toEqual([{ table: "users", columns: ["tenant_id", "email"] }]);
    expect(
      uniqueSetsIn(
        'ALTER TABLE "users" ADD CONSTRAINT "UQ" UNIQUE ("email"), ADD PRIMARY KEY ("id")',
      ),
    ).toEqual([
      { table: "users", columns: ["email"] },
      { table: "users", columns: ["id"] },
    ]);
  });

  it("leaves out an index on an expression, which no conflict target names", () => {
    expect(uniqueSetsIn('CREATE UNIQUE INDEX "IDX" ON "users" (lower("email"))')).toEqual([]);
  });
});
