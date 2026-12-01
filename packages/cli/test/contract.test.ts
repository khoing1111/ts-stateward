import {
  cpSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";
import { afterAll, describe, expect, it } from "vitest";
import { main } from "../src/main.js";
import type { CliEnv } from "../src/main.js";

/**
 * R137: what `check --format json` prints must satisfy the shared contract
 * (`contract/findings.schema.json`), so a field added here without the schema fails this test.
 * The schema is written for JSON Schema 2020-12 (`unevaluatedProperties`), which `ajv/dist/2020`
 * reads; the schema's own `x-contract-version` is a keyword Ajv must be told about.
 */
const fixtures = fileURLToPath(new URL("fixtures", import.meta.url));
const root = fileURLToPath(new URL("../../..", import.meta.url));
const nestTypes = fileURLToPath(
  new URL("../../plugin-nestjs/node_modules/@nestjs", import.meta.url),
);
const schemaFile = fileURLToPath(
  new URL("../../../../contract/findings.schema.json", import.meta.url),
);

const ajv = new Ajv2020({ strict: true, strictTypes: false, allErrors: true });
ajv.addKeyword("x-contract-version");
const validate = ajv.compile(JSON.parse(readFileSync(schemaFile, "utf8")));

const copies: string[] = [];
afterAll(() => {
  for (const dir of copies) rmSync(dir, { recursive: true, force: true });
});

async function json(argv: readonly string[], cwd: string): Promise<unknown> {
  let stdout = "";
  const env: CliEnv = {
    cwd,
    stdout: (text) => (stdout += text),
    stderr: () => undefined,
    color: false,
  };
  await main(["check", "--format", "json", ...argv], env);
  return JSON.parse(stdout);
}

function valid(output: unknown): void {
  const ok = validate(output);
  const errors = (ok ? [] : (validate.errors ?? [])).map(
    (error) => `${error.instancePath} ${error.message ?? ""} ${JSON.stringify(error.params)}`,
  );
  expect(errors).toEqual([]);
}

/** A copy of the fact-keys fixture (NestJS routes calling packages no `facts` line states). */
function factKeys(unstatedCalls: "unstated" | "not-checked"): string {
  const dir = mkdtempSync(path.join(fixtures, "tmp-"));
  copies.push(dir);
  cpSync(path.join(fixtures, "fact-keys"), dir, { recursive: true });
  cpSync(path.join(dir, "packages"), path.join(dir, "node_modules"), { recursive: true });
  rmSync(path.join(dir, "packages"), { recursive: true, force: true });
  symlinkSync(realpathSync(nestTypes), path.join(dir, "node_modules", "@nestjs"), "dir");
  const rule =
    unstatedCalls === "unstated" ? '"error"' : '["error", { unstatedCalls: "not-checked" }]';
  writeFileSync(
    path.join(dir, "stateward.config.mjs"),
    [
      'import { errors } from "@stateward/plugin-errors";',
      'import { nestjs } from "@stateward/plugin-nestjs";',
      "export default {",
      '  preset: "recommended",',
      "  plugins: [errors(), nestjs()],",
      '  addons: ["nestjs/error-becomes-500"],',
      `  rules: { "nestjs/error-becomes-500": ${rule} },`,
      "};",
      "",
    ].join("\n"),
  );
  return dir;
}

describe(
  "check --format json satisfies contract/findings.schema.json",
  { timeout: 120_000 },
  () => {
    it("examples/basic, with its fixes verified", async () => {
      const output = await json(["--verify-fixes", "--cwd", "examples/basic"], root);
      expect(output).toMatchObject({ unstated: 0 });
      valid(output);
    });

    it("places judged without unstated calls: `unstated` counts them", async () => {
      const output = await json([], factKeys("unstated"));
      expect(output).toHaveProperty("unstated");
      expect(output).not.toMatchObject({ unstated: 0 });
      valid(output);
    });

    it("a place not checked for want of a `facts` line carries `needs` and `unnamed`", async () => {
      const output = await json([], factKeys("not-checked"));
      const text = JSON.stringify(output);
      expect(text).toContain('"needs"');
      expect(text).toContain('"unnamed"');
      valid(output);
    });

    it("findings that stand against a stated guarantee carry `against` and `guarantees`", async () => {
      const output = await json([], path.join(fixtures, "guarantees"));
      const text = JSON.stringify(output);
      expect(text).toContain('"against":true');
      expect(text).toContain('"guarantees"');
      valid(output);
    });
  },
);
