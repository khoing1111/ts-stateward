import { describe, expect, it } from "vitest";
import { applyConfigEdit, factLineEdit, factLineFixes } from "../src/fact-lines.js";
import type { FactNeed } from "../src/types.js";

const SAVE: FactNeed = {
  module: "typeorm",
  name: "Repository.save",
  version: "0.3.17",
  states: ["rejects"],
};

function written(file: string, text: string, need: FactNeed = SAVE): string | undefined {
  const edit = factLineEdit(file, text, need, "nothing");
  return edit === undefined ? undefined : applyConfigEdit(text, edit);
}

describe("factLineEdit", () => {
  it("adds `facts` to a config that has none, with the version the project runs", () => {
    const text = `import { defineConfig } from "stateward";\n\nexport default defineConfig({\n  preset: "recommended",\n});\n`;
    expect(written("stateward.config.ts", text)).toBe(
      `import { defineConfig } from "stateward";\n\nexport default defineConfig({\n  preset: "recommended",\n  facts: { typeorm: { "@versions": "0.3.17", "Repository.save": { rejects: [] } } },\n});\n`,
    );
  });

  it("adds the module's table to `facts`, and the line to a table that is there", () => {
    const text = `export default {\n  facts: {\n    axios: { get: { throws: [] } },\n  },\n};\n`;
    expect(written("stateward.config.mjs", text)).toBe(
      `export default {\n  facts: {\n    axios: { get: { throws: [] } },\n    typeorm: { "@versions": "0.3.17", "Repository.save": { rejects: [] } },\n  },\n};\n`,
    );
    const table = `export default {\n  facts: { typeorm: { "@versions": "0.3.17", "Repository.find": { rejects: [] } } },\n};\n`;
    expect(written("stateward.config.mjs", table)).toBe(
      `export default {\n  facts: { typeorm: { "@versions": "0.3.17", "Repository.find": { rejects: [] }, "Repository.save": { rejects: [] } } },\n};\n`,
    );
  });

  it("follows a `const` the default export names, and writes JSON with quoted keys", () => {
    const text = `const config = { preset: "recommended" };\nexport default config;\n`;
    expect(written("stateward.config.js", text)).toContain(
      `preset: "recommended", facts: { typeorm: { "@versions": "0.3.17", "Repository.save": { rejects: [] } } } }`,
    );
    expect(
      written("stateward.config.json", `{ "preset": "recommended" }`, {
        module: "node:path",
        name: "join",
        states: ["throws", "rejects"],
      }),
    ).toBe(
      `{ "preset": "recommended", "facts": { "node:path": { "join": { "throws": [], "rejects": [] } } } }`,
    );
  });

  it("gives no edit for a config it cannot edit safely, or a call it already states", () => {
    for (const text of [
      `export default { ...shared };\n`,
      `export default { facts: { ...shared } };\n`,
      `export default { facts: makeFacts() };\n`,
      `export default { facts: { [name]: {} } };\n`,
      `export default load();\n`,
      `export default { facts: { typeorm: { "Repository.save": { rejects: ["X"] } } } };\n`,
    ]) {
      expect(written("stateward.config.ts", text)).toBeUndefined();
    }
  });

  it("offers both choices, leaving the class to the developer", () => {
    const text = `export default {};\n`;
    const fixes = factLineFixes("stateward.config.ts", text, [SAVE]);
    expect(fixes.map((fix) => [fix.title, applyConfigEdit(text, fix.edit)])).toEqual([
      [
        "state that `Repository.save` rejects with nothing",
        `export default { facts: { typeorm: { "@versions": "0.3.17", "Repository.save": { rejects: [] } } } };\n`,
      ],
      [
        "state what `Repository.save` rejects with…",
        `export default { facts: { typeorm: { "@versions": "0.3.17", "Repository.save": { rejects: ["ErrorClass"] } } } };\n`,
      ],
    ]);
  });
});
