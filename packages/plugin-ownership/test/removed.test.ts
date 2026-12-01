import { describe, expect, it } from "vitest";
import { parseConfig } from "@stateward/core";
import { ownership } from "../src/index.js";

/*
 * R132 removed `ownership/resource-not-released` and the `Release` guarantee. The id still loads,
 * with the "was removed" notice; what the pack still proves (`Owned`, `Opaque`) is tested in its
 * own files.
 */
describe("ownership: the removed rule", () => {
  it("loads a config that names it, with one notice", () => {
    const result = parseConfig(
      {
        plugins: [ownership()],
        rules: {
          "ownership/resource-not-released": ["error", { ignore: ["start*"] }],
          "ownership/state-written-outside-owner": "warning",
        },
      },
      "/project",
    );
    expect(result).toMatchObject({
      ok: true,
      value: {
        rules: { "ownership/state-written-outside-owner": "warning" },
        warnings: [
          "`ownership/resource-not-released` was removed from stateward and has no effect; delete it from your config",
        ],
      },
    });
  });
});
