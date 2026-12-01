import { describe, expect, it } from "vitest";
import { defaults, parseConfig } from "../src/index.js";
import type { Plugin } from "../src/index.js";

/* Packs contribute their own default excludes (`Plugin.defaultExclude`); core keeps none of a library's. */

const cypressLike: Plugin = {
  name: "cypress",
  description: "cypress",
  rules: {},
  defaultExclude: ["**/*.cy.*", "**/cypress/**"],
};

function excludeOf(config: Record<string, unknown>): readonly string[] {
  const parsed = parseConfig(config, "/w");
  if (!parsed.ok) return parsed.errors;
  return parsed.value.exclude;
}

describe("a pack's default excludes", () => {
  it("are not in core's defaults", () => {
    expect(defaults.exclude).not.toContain("**/*.cy.*");
    expect(defaults.exclude).not.toContain("**/cypress/**");
  });

  it("join the default list while the pack is loaded", () => {
    expect(excludeOf({ plugins: [cypressLike] })).toEqual([
      ...defaults.exclude,
      "**/*.cy.*",
      "**/cypress/**",
    ]);
    expect(excludeOf({ plugins: [] })).toEqual(defaults.exclude);
  });

  it("join a config's list that keeps core's defaults", () => {
    expect(excludeOf({ plugins: [cypressLike], exclude: [...defaults.exclude, "gen/**"] })).toEqual(
      [...defaults.exclude, "gen/**", "**/*.cy.*", "**/cypress/**"],
    );
  });

  it("are left out when the config writes its own list without the defaults", () => {
    const parsed = parseConfig({ plugins: [cypressLike], exclude: ["gen/**"] }, "/w");
    expect(parsed.ok && parsed.value.exclude).toEqual(["gen/**"]);
    expect(parsed.ok && parsed.value.replacesDefaultExclude).toBe(true);
  });

  it("must be a list of globs", () => {
    expect(excludeOf({ plugins: [{ ...cypressLike, defaultExclude: "e2e" }] })).toEqual([
      'plugin "cypress": defaultExclude must be an array of globs',
    ]);
  });
});
