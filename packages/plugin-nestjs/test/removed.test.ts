import { describe, expect, it } from "vitest";
import { parseConfig } from "@stateward/core";
import { nestjs } from "../src/index.js";

/*
 * R135 removed `nestjs/excluded-field-in-response` and its `never-returned` guarantee. The id
 * still loads, with the "was removed" notice.
 */
describe("nestjs: the removed rule", () => {
  it("loads a config that names it, with one notice", () => {
    const result = parseConfig(
      {
        plugins: [nestjs()],
        rules: {
          "nestjs/excluded-field-in-response": "error",
          "nestjs/body-dropped-by-204": "warning",
        },
      },
      "/project",
    );
    expect(result).toMatchObject({
      ok: true,
      value: {
        rules: { "nestjs/body-dropped-by-204": "warning" },
        warnings: [
          "`nestjs/excluded-field-in-response` was removed from stateward and has no effect; delete it from your config",
        ],
      },
    });
  });
});

describe("nestjs: a rule this release made off by default", () => {
  const ID = "nestjs/validator-type-mismatch";
  const NOTE =
    "`nestjs/validator-type-mismatch` is off by default since 1.3 (right 67% of the time on real projects); your config turns it on";

  function notes(config: Record<string, unknown>): readonly string[] {
    const result = parseConfig({ plugins: [nestjs()], ...config }, "/project");
    if (!result.ok) throw new Error(result.errors.join("\n"));
    return result.value.notes;
  }

  it("gives one note when `rules` turns it on", () => {
    expect(notes({ rules: { [ID]: "warning" } })).toEqual([NOTE]);
  });

  it("gives none when `addons` turns it on, or `rules` turns it off", () => {
    expect(notes({ addons: [ID], rules: { [ID]: "warning" } })).toEqual([]);
    expect(notes({ rules: { [ID]: "off" } })).toEqual([]);
  });

  it("takes the figure from where the rule's page does", async () => {
    const loaded = await nestjs().rules["validator-type-mismatch"].load();
    expect(loaded.meta.explain).toContain(
      "It is off by default because 67% of its findings on real projects were right (10 of 15 checked)",
    );
  });
});
