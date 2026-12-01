import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { check, loadAllRules, parseConfig } from "@stateward/core/internal";
import type { Finding, PackageFactsInput } from "@stateward/core";
import { expectMessageStandard } from "@stateward/core/testing";
import { errors } from "@stateward/plugin-errors";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { nestjs } from "../src/index.js";
import { fixture, relatedOf, shown } from "./helpers.js";

// A package is known by its contract (0041): neither the `@throws` on its declarations nor its
// code is read. Without a `facts` line, a call into it is not checked; the config's line decides.

const RULE = "nestjs/error-becomes-500";
// R132: by default a package call no `facts` line states is counted apart, not "not checked";
// these tests read the per-route finding and its hint, so they ask for it.
const NOT_CHECKED = {
  "nestjs/error-becomes-500": ["error", { unstatedCalls: "not-checked" }],
} as const;
const dir = fixture("error500-tagged");
const lib = path.join(dir, "node_modules", "bq-kit");
const text = (file: string): string => readFileSync(file, "utf8");

const SOURCE = `export class FooError extends Error {}

export class Client {
  async query(options) {
    return options.query;
  }

  async queryStrict(options) {
    throw new FooError(options.query);
  }
}

export const client = new Client();
`;

const TYPES = `export declare class FooError extends Error {}
export declare class Client {
  /**
   * Runs a query.
   * @throws {Error} If a query is not specified.
   */
  query(options: { query: string }): Promise<string>;
  /**
   * Runs a query in strict mode.
   * @throws {Error} If a query is not specified.
   */
  queryStrict(options: { query: string }): Promise<string>;
}
export declare const client: Client;
`;

beforeAll(async () => {
  await loadAllRules([errors()]);
  mkdirSync(lib, { recursive: true });
  writeFileSync(
    path.join(lib, "package.json"),
    '{ "name": "bq-kit", "version": "7.9.4", "type": "module", "main": "index.js", "types": "index.d.ts" }\n',
  );
  writeFileSync(path.join(lib, "index.js"), SOURCE);
  writeFileSync(path.join(lib, "index.d.ts"), TYPES);
});

afterAll(() => {
  rmSync(path.join(dir, "node_modules"), { recursive: true, force: true });
});

/** The rule's findings, each held to the message standard. */
function ruleFindings(facts: PackageFactsInput): readonly Finding[] {
  const parsed = parseConfig(
    {
      preset: "recommended",
      plugins: [errors(), nestjs()],
      addons: [RULE],
      rules: NOT_CHECKED,
      facts,
    },
    dir,
  );
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  const result = check({ config: parsed.value, cwd: dir });
  const ours = result.findings.filter((one) => one.ruleId === RULE);
  expectMessageStandard(ours);
  return ours;
}

function findings(facts: PackageFactsInput = {}): { kind: string; at: string; message: string }[] {
  return shown(ruleFindings(facts), text).map(({ kind, at, message }) => ({ kind, at, message }));
}

const problem = (at: string, name: string, route: string) => ({
  kind: "problem",
  at,
  message: `\`${name}\` reaches \`GET ${route}\` with no HTTP status, so NestJS answers 500 Internal Server Error`,
});

describe("nestjs/error-becomes-500: a package's `@throws` tag", () => {
  it("is not read: without facts, the calls are not checked", () => {
    expect(findings()).toEqual([
      {
        kind: "unknown",
        at: "list",
        message:
          "not checked: whether `GET /bq` answers 500: `client.query` (bq-kit 7.9.4: its errors are not stated)",
      },
      {
        kind: "unknown",
        at: "strict",
        message:
          "not checked: whether `GET /bq/strict` answers 500: `client.queryStrict` (bq-kit 7.9.4: its errors are not stated)",
      },
    ]);
  });

  it("gives way to the config's facts that the function rejects with `Error`", () => {
    const found = findings({ "bq-kit": { "Client.query": { rejects: ["Error"] } } });
    expect(found.filter((one) => one.at === "list")).toEqual([problem("list", "Error", "/bq")]);
  });

  it("says the call rejects with the error a `rejects` fact states, not that it throws it", () => {
    const found = ruleFindings({ "bq-kit": { "Client.query": { rejects: ["Error"] } } });
    expect(found.flatMap((one) => relatedOf(one, text)).map((one) => one.message)).toContain(
      "`client.query()` rejects with `Error`",
    );
  });

  it("gives way to the config's facts that the function rejects with nothing", () => {
    const found = findings({ "bq-kit": { "Client.query": { rejects: [] } } });
    expect(found.filter((one) => one.at === "list")).toEqual([]);
  });
});
