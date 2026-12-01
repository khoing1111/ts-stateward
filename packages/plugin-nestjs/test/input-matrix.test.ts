// The probe matrix: for each declared type and each way a handler reads its input, what the pack
// says `ValidationPipe` does against what NestJS 12.5.1 did. The fixtures are generated from the
// probe `nest-probe/src/n39-input-matrix.ts`; each route's comment records the probe's answer.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { main } from "stateward";
import { fixture } from "./helpers.js";

type Row = {
  handler: string;
  params: { receives: string; findings: { rule: string; message: string }[] }[];
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isParam(value: unknown): value is Row["params"][number] {
  return (
    isObject(value) &&
    typeof value.receives === "string" &&
    Array.isArray(value.findings) &&
    value.findings.every(
      (one) => isObject(one) && typeof one.rule === "string" && typeof one.message === "string",
    )
  );
}

function isRow(value: unknown): value is Row {
  return (
    isObject(value) &&
    typeof value.handler === "string" &&
    Array.isArray(value.params) &&
    value.params.every(isParam)
  );
}

async function routes(name: string): Promise<Row[]> {
  let stdout = "";
  const code = await main(["routes", "--format", "json", "--no-cache"], {
    cwd: fixture(name),
    stdout: (text) => (stdout += text),
    stderr: () => undefined,
    color: false,
  });
  expect(code).toBe(0);
  const rows: unknown = JSON.parse(stdout);
  if (!Array.isArray(rows) || !rows.every(isRow)) throw new Error("not routes rows");
  return rows;
}

/** Each route's probe answer, from the comment above it: `validated` or `not validated`. */
function probed(name: string): Map<string, "validated" | "not validated"> {
  const text = readFileSync(path.join(fixture(name), "matrix.controller.ts"), "utf8");
  const found = new Map<string, "validated" | "not validated">();
  for (const match of text.matchAll(
    /\/\/ probe: \d+, (validated|not validated)\n\s+@\w+\("[^"]*"\)\n\s+(\w+)\(/g,
  )) {
    const [, verdict, handler] = match;
    if (handler !== undefined && (verdict === "validated" || verdict === "not validated")) {
      found.set(handler, verdict);
    }
  }
  return found;
}

/** What the pack says the pipe does, from what the parameter receives. */
function said(receives: string): string {
  if (receives.startsWith("validated by ValidationPipe")) return "validated";
  if (receives.endsWith("not validated")) return "not validated";
  return `unclear: ${receives}`;
}

describe("the input probe matrix", () => {
  for (const name of ["input-matrix", "input-matrix-custom"]) {
    it(`agrees with the probe for every route (${name})`, async () => {
      const expected = probed(name);
      expect(expected.size).toBe(55);
      const rows = await routes(name);
      const got = new Map(rows.map((row) => [row.handler, said(row.params[0]?.receives ?? "")]));
      expect(Object.fromEntries(got)).toEqual(Object.fromEntries(expected));
    });
  }

  it("words each body it does not validate by the declared type", async () => {
    const rows = await routes("input-matrix");
    const messages = rows
      .filter((row) => row.handler.startsWith("body_") || row.handler.startsWith("custom_"))
      .flatMap((row) =>
        (row.params[0]?.findings ?? []).map((one) => `${row.handler}: ${one.message}`),
      );
    const OBJECT = "which TypeScript emits as `Object`, so `ValidationPipe` does not validate it";
    expect(messages).toEqual([
      "body_iface: `v` is typed with the interface `IDto`, so `ValidationPipe` does not validate it",
      "body_alias: `v` is typed with the type alias `TDto`, so `ValidationPipe` does not validate it",
      `body_record: \`v\` is typed \`Record<string, unknown>\`, ${OBJECT}`,
      `body_partial: \`v\` is typed \`Partial<Dto>\`, ${OBJECT}`,
      `body_union: \`v\` is typed \`Dto | Other\`, ${OBJECT}`,
      `body_orUndefined: \`v\` is typed \`Dto | undefined\`, ${OBJECT}`,
      "body_array: `v` is typed as an array, so `ValidationPipe` does not validate it",
      "body_string: `v` is typed `string`, so `ValidationPipe` does not validate it",
      `body_pkgIface: \`v\` is typed \`ValidationPipeOptions\`, ${OBJECT}`,
      "custom_dto: `v` is read with the custom decorator `@FromBody()`, so `ValidationPipe` does not validate it",
    ]);
  });
});
