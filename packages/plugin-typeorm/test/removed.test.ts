import { describe, expect, it } from "vitest";
import { parseConfig } from "@stateward/core";
import { typeorm } from "../src/index.js";

/*
 * R132 removed `typeorm/convention/sql-built-from-string`, which R129 had renamed from
 * `typeorm/sql-built-from-string`. Both ids still load, with the "was removed" notice.
 */
describe("typeorm: the removed rule", () => {
  it("declares both of its ids as removed, and no longer renames the old one", () => {
    const plugin = typeorm();
    expect(plugin.removed).toEqual([
      "typeorm/sql-built-from-string",
      "typeorm/convention/sql-built-from-string",
    ]);
    expect(plugin.renamed).toBeUndefined();
    expect(Object.keys(plugin.rules)).not.toContain("convention/sql-built-from-string");
  });

  it("loads a config that names either id, with one notice each", () => {
    const result = parseConfig(
      {
        plugins: [typeorm()],
        rules: {
          "typeorm/sql-built-from-string": "error",
          "typeorm/convention/sql-built-from-string": "error",
        },
      },
      "/project",
    );
    expect(result).toMatchObject({
      ok: true,
      value: {
        rules: {},
        warnings: [
          "`typeorm/sql-built-from-string` was removed from stateward and has no effect; delete it from your config",
          "`typeorm/convention/sql-built-from-string` was removed from stateward and has no effect; delete it from your config",
        ],
      },
    });
  });
});
