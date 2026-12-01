import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { createChecker, parseConfig } from "@stateward/core";
import type { Finding, PackageFactsInput, RuleConfig } from "@stateward/core";
import { checkFixture, expectMessageStandard, typeErrorsOfText } from "@stateward/core/testing";
import { node } from "../src/index.js";
import { ADDONS, check, fixTitles, fixture, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

const RULE = "node/external-data-not-validated";

function at(level: "casts" | "flows" | "any"): Record<string, RuleConfig> {
  return { [RULE]: ["warning", { level }] };
}

function findings(name: string, config: Record<string, RuleConfig> = {}): Shown[] {
  return shown(check(name, "external-data-not-validated", config));
}

function hint(type: string, name = `is${type}`): string {
  const guard = `${name}(value: unknown): value is ${type}`;
  return `check it first with a type guard \`${guard}\`, or parse it with a function that takes \`unknown\` and returns that type`;
}

/** The fix line for a type written out: the guard is described by what it returns. */
function written(type: string): string {
  return `check it first with a type guard that takes \`unknown\` and returns \`value is ${type}\`, or parse it with a function that takes \`unknown\` and returns that type`;
}

/** The fix line for an environment variable used as a `string`. */
function unset(name: string, value: string, key: string): string {
  return `check that it is set: \`const ${name} = ${value}; if (${name} === undefined) throw new Error("${key} is not set")\``;
}

/** An environment variable used as a `string`. */
function envString(code: string, name: string, key: string): Shown {
  return {
    kind: "problem",
    at: code,
    message: `${typed(code, ENV)} \`string\` without validation`,
    hint: unset(name, code, key),
  };
}

/** `` `body` is the result of `JSON.parse` and is used as `` */
function from(name: string, origin: string): string {
  return `\`${name}\` is the result of \`${origin}\` and is used as`;
}

/** `` the result of `JSON.parse` is used as `` */
function direct(origin: string): string {
  return `the result of \`${origin}\` is used as`;
}

/** `` `raw` is `unknown` and is used as `` */
function typed(name: string, type: string): string {
  return `\`${name}\` is \`${type}\` and is used as`;
}

const ENV = "string | undefined";

function problem(
  code: string,
  lead: string,
  type: string,
  name?: string,
  guarded: string = type,
): Shown {
  return {
    kind: "problem",
    at: code,
    message: `${lead} \`${type}\` without validation`,
    hint: hint(guarded, name),
  };
}

/** The finding, with the fix line that says a quick fix writes the guard. */
function fixed(finding: Shown): Shown {
  return { ...finding, hint: `${finding.hint} (quick fix)` };
}

const SOURCE_CASTS: readonly Shown[] = [
  fixed(problem("body", from("body", "JSON.parse"), "Order")),
  fixed(problem("await response.json()", direct("response.json()"), "Order")),
  fixed(problem("body", from("body", "JSON.parse"), "Order")),
  problem("id", from("id", "JSON.parse"), "string", "isString"),
  problem("process.env.MODE", typed("process.env.MODE", ENV), "Mode"),
  envString("process.env.API_KEY", "apiKey", "API_KEY"),
  fixed(problem("res.json()", direct("res.json()"), "Order")),
  envString("SECRET", "secret", "SECRET"),
  envString("env.TOKEN", "token", "TOKEN"),
];

describe("node/external-data-not-validated: casts (the default level)", () => {
  it("reports `as T` and `as Promise<T>` on external data, and `!` on `process.env`", () => {
    expect(findings("input-casts")).toEqual(SOURCE_CASTS);
    expect(findings("input-casts", at("flows"))).toEqual(SOURCE_CASTS);
  });

  it("does not report values used without a cast", () => {
    expect(findings("input-flows")).toEqual([]);
    expect(findings("input-any")).toEqual([]);
  });

  it("offers a type guard for an object type, and none for a primitive or a literal union", () => {
    expect(check("input-casts", "external-data-not-validated").map(fixTitles)).toEqual([
      ["add a type guard `isOrder` for `Order`"],
      ["add a type guard `isOrder` for `Order`"],
      ["add a type guard `isOrder` for `Order`"],
      [],
      [],
      [],
      ["add a type guard `isOrder` for `Order`"],
      [],
      [],
    ]);
  });
});

describe("node/external-data-not-validated: flows", () => {
  it("also reports external data assigned, passed, returned or converted without a check", () => {
    expect(findings("input-flows", at("flows"))).toEqual([
      fixed(problem("body", from("body", "JSON.parse"), "Order")),
      fixed(problem("JSON.parse(text)", direct("JSON.parse"), "Order")),
      fixed(problem("body", from("body", "JSON.parse"), "Order")),
      problem("data.total", from("data.total", "response.json()"), "number", "isNumber"),
      problem("process.env.PORT", typed("process.env.PORT", ENV), "number", "isNumber"),
      problem("process.env.DEBUG", typed("process.env.DEBUG", ENV), "boolean", "isBoolean"),
      fixed(problem("res.json()", direct("res.json()"), "Order")),
      fixed(problem("fetch(url).then((res) => res.json())", direct("res.json()"), "Order")),
      fixed(
        problem(
          "raw ? JSON.parse(raw) : null",
          from("raw ? JSON.parse(raw) : null", "JSON.parse"),
          "Order | null",
          "isOrder",
          "Order",
        ),
      ),
      fixed(
        problem(
          'JSON.parse(raw ?? "{}") ?? { id: "", total: 0 }',
          from('JSON.parse(raw ?? "{}") ?? { id: "", total: 0 }', "JSON.parse"),
          "Order",
        ),
      ),
      fixed(problem("JSON.parse(text)", direct("JSON.parse"), "Order")),
      {
        kind: "problem",
        at: "body",
        message:
          "`body` is the result of `JSON.parse` and is used as `{ id: string }` without validation",
        hint: written("{ id: string }"),
      },
      {
        kind: "problem",
        at: "p",
        message: "`p` is `string` and is used as `number` without validation",
        hint: "convert and check it: `const port = Number(p); if (!Number.isFinite(port)) throw …`",
      },
    ]);
  });

  it("does not report an `any` value that is not external data", () => {
    expect(findings("input-any", at("flows"))).toEqual([]);
  });
});

describe("node/external-data-not-validated: any", () => {
  it("also reports every `any` value used as a type, and `as T` on any `unknown` value", () => {
    expect(findings("input-any", at("any"))).toEqual([
      fixed(problem("rows[0]", typed("rows[0]", "any"), "Order | undefined", "isOrder", "Order")),
      fixed(problem("rows[0]", typed("rows[0]", "any"), "Order", "isOrder")),
    ]);
    expect(findings("input-casts", at("any"))).toEqual([
      ...SOURCE_CASTS.slice(0, 2),
      fixed(problem("raw", typed("raw", "unknown"), "Order")),
      ...SOURCE_CASTS.slice(2, 6),
      problem("error", typed("error", "unknown"), "Error"),
      fixed(problem("order as unknown", typed("order as unknown", "unknown"), "Order")),
      ...SOURCE_CASTS.slice(6),
    ]);
  });
});

describe("node/external-data-not-validated: fix lines for types without a usable name", () => {
  it("describes the guard for a type written out, asks for a parser for a type parameter, and checks that an environment variable is set", () => {
    expect(findings("input-hints")).toEqual([
      {
        kind: "problem",
        at: "JSON.parse(text)",
        message:
          "the result of `JSON.parse` is used as `{ assetProfiles: AssetProfile[] }` without validation",
        hint: written("{ assetProfiles: AssetProfile[] }"),
      },
      {
        kind: "problem",
        at: "JSON.parse(text)",
        message:
          "the result of `JSON.parse` is used as `Record<string, string[]>` without validation",
        hint: written("Record<string, string[]>"),
      },
      {
        kind: "problem",
        at: "JSON.parse(text)",
        message:
          "the result of `JSON.parse` is used as `{ authorizationEndpoint: string; tokenEndpoint: string; userinfoEndpoint: string }` without validation",
        hint: written("{ authorizationEndpoint: string; tokenEndpoint: string; …"),
      },
      {
        kind: "problem",
        at: "JSON.parse(file)",
        message: "the result of `JSON.parse` is used as `T` without validation",
        hint: "check it first: take a parser for `T` as a parameter, or return `unknown` and let the caller check it",
      },
      envString("process.env.IMMICH_TEST_POSTGRES_URL", "testUrl", "IMMICH_TEST_POSTGRES_URL"),
      envString("process.env.AWS_REGION", "region", "AWS_REGION"),
    ]);
  });
});

describe("node/external-data-not-validated: not reported", () => {
  it("accepts a type guard, an assertion function and parsers that take `unknown`, at every level", () => {
    expect(findings("input-correct")).toEqual([]);
    expect(findings("input-correct", at("flows"))).toEqual([]);
    expect(findings("input-correct", at("any"))).toEqual([]);
  });

  it("skips the project's test files", () => {
    // The option replaces the default: the helpers under `test/` and `tests/` are checked.
    expect(findings("input-tests", { [RULE]: ["warning", { tests: ["**/*.check.ts"] }] })).toEqual([
      fixed(problem("JSON.parse(text)", direct("JSON.parse"), "Order")),
      envString("process.env.DATABASE_URL", "databaseUrl", "DATABASE_URL"),
      fixed(problem("JSON.parse(text)", direct("JSON.parse"), "Order")),
    ]);
    expect(findings("input-tests")).toEqual([
      fixed(problem("JSON.parse(text)", direct("JSON.parse"), "Order")),
    ]);
  });

  it("skips `*.e2e-spec.*` files and the files of a `test/` or `tests/` folder by default, though the fixture itself is under `test/`", () => {
    const dir = fixture("input-tests");
    const parsed = parseConfig(
      { plugins: [node()], preset: "recommended", addons: ADDONS, exclude: ["**/node_modules/**"] },
      dir,
    );
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const checker = createChecker({ config: parsed.value, cwd: dir, cache: false });
    const files = checker
      .check()
      .findings.filter((finding) => finding.ruleId === RULE)
      .map((finding) => path.relative(dir, finding.location.file));
    expect(files).toEqual(["orders.check.ts"]);
  });
});

/** The text a finding's first fix inserts. */
function inserted(finding: Finding | undefined): string {
  if (finding?.kind !== "problem") throw new Error("expected a problem");
  const text = finding.fixes[0]?.edits[0]?.newText;
  if (text === undefined) throw new Error("expected a fix");
  return text;
}

const ORDER_TYPES = `
export type Address = { street: string; zip?: number };
export type Order = {
  id: string;
  status: "open" | "paid";
  total: number;
  note: string | null;
  tags: string[];
  address: Address;
  lines: { sku: string; quantity: number }[];
};
`;

/** The generated `isOrder`, compiled to JavaScript and run in a fresh context. */
function loadGuard(code: string): (value: unknown) => unknown {
  const js = ts.transpileModule(`${code}\nexports.isOrder = isOrder;\n`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports: Record<string, unknown> = {};
  vm.runInNewContext(js, { exports });
  const isOrder = exports.isOrder;
  if (typeof isOrder !== "function") throw new Error("no isOrder");
  return (value) => {
    const accepted: unknown = Reflect.apply(isOrder, undefined, [value]);
    return accepted;
  };
}

const VALID = {
  id: "o1",
  status: "open",
  total: 12,
  note: null,
  tags: ["a"],
  address: { street: "Main" },
  lines: [{ sku: "s1", quantity: 2 }],
};

describe("node/external-data-not-validated: the generated type guard", () => {
  const guard = inserted(check("input-casts", "external-data-not-validated")[0]);

  it("is written for every object type the type holds", () => {
    expect(guard).toBe(`

function isOrder(value: unknown): value is Order {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    "status" in value &&
    (value.status === "open" || value.status === "paid") &&
    "total" in value &&
    typeof value.total === "number" &&
    "note" in value &&
    (value.note === null || typeof value.note === "string") &&
    "tags" in value &&
    (Array.isArray(value.tags) && value.tags.every((item: unknown) => typeof item === "string")) &&
    "address" in value &&
    isAddress(value.address) &&
    "lines" in value &&
    (Array.isArray(value.lines) && value.lines.every((item: unknown) => isOrderLines(item)))
  );
}

function isAddress(value: unknown): value is Address {
  return (
    typeof value === "object" &&
    value !== null &&
    "street" in value &&
    typeof value.street === "string" &&
    (!("zip" in value) || (value.zip === undefined || typeof value.zip === "number"))
  );
}

function isOrderLines(value: unknown): value is { sku: string; quantity: number; } {
  return (
    typeof value === "object" &&
    value !== null &&
    "sku" in value &&
    typeof value.sku === "string" &&
    "quantity" in value &&
    typeof value.quantity === "number"
  );
}`);
  });

  it("compiles under strict", () => {
    expect(typeErrorsOfText(`${ORDER_TYPES}${guard}\nexport { isOrder };\n`)).toBe("");
  });

  it("accepts valid values and rejects invalid ones", () => {
    const accepts = loadGuard(guard);
    expect(accepts(VALID)).toBe(true);
    expect(accepts({ ...VALID, address: { street: "Main", zip: 1000 } })).toBe(true);
    expect(accepts({ ...VALID, lines: [] })).toBe(true);
    expect(accepts(null)).toBe(false);
    expect(accepts("order")).toBe(false);
    expect(accepts({ ...VALID, id: 1 })).toBe(false);
    expect(accepts({ ...VALID, status: "closed" })).toBe(false);
    expect(accepts({ ...VALID, note: undefined })).toBe(false);
    expect(accepts({ ...VALID, tags: ["a", 2] })).toBe(false);
    expect(accepts({ ...VALID, address: { street: "Main", zip: "1000" } })).toBe(false);
    expect(accepts({ ...VALID, lines: [{ sku: "s1" }] })).toBe(false);
    expect(
      accepts(Object.fromEntries(Object.entries(VALID).filter(([key]) => key !== "total"))),
    ).toBe(false);
  });

  it("is offered where the code is, as it compiles there", () => {
    const parsed = parseConfig(
      { plugins: [node()], preset: "recommended", addons: ADDONS },
      fixture("input-casts"),
    );
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const checker = createChecker({
      config: parsed.value,
      cwd: fixture("input-casts"),
      cache: false,
    });
    const reviewed = checker
      .reviewFixes(checker.check().findings.filter((finding) => finding.ruleId === RULE))
      .map((review) => fixTitles(review.finding));
    const GUARD = ["add a type guard `isOrder` for `Order`"];
    expect(reviewed).toEqual([GUARD, GUARD, GUARD, [], [], [], GUARD, [], []]);
  });
});

describe("node/external-data-not-validated: guards for types that share a name", () => {
  const guard = inserted(check("input-clash", "external-data-not-validated")[0]);

  it("writes one guard per type, named after the owner and property on a clash", () => {
    expect(guard).toContain("isAddress(value.billing)");
    expect(guard).toContain("isOrderShippingAddress(value.shipping)");
    expect(guard).toContain(
      '(!("note" in value) || (value.note === undefined || typeof value.note === "string"))',
    );
  });

  it("rejects a billing address where a shipping address belongs", () => {
    const accepts = loadGuard(guard);
    const billing = { iban: "DE00" };
    const shipping = { street: "Main", note: "back door" };
    expect(accepts({ id: "o1", billing, shipping })).toBe(true);
    expect(accepts({ id: "o1", billing, shipping: { street: "Main" } })).toBe(true);
    expect(accepts({ id: "o1", billing, shipping: billing })).toBe(false);
    expect(accepts({ id: "o1", billing: shipping, shipping })).toBe(false);
  });

  it("is offered with nested guards that return `boolean`, as the file cannot name them", () => {
    const dir = fixture("input-clash");
    const parsed = parseConfig({ plugins: [node()], preset: "recommended", addons: ADDONS }, dir);
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const checker = createChecker({ config: parsed.value, cwd: dir, cache: false });
    const [review] = checker.reviewFixes(
      checker.check().findings.filter((finding) => finding.ruleId === RULE),
    );
    const text = inserted(review?.finding);
    expect(text).toContain("function isOrder(value: unknown): value is Order {");
    expect(text).toContain("function isAddress(value: unknown): boolean {");
    expect(text).toContain("function isOrderShippingAddress(value: unknown): boolean {");
  });
});

describe("node/external-data-not-validated: a JSON round trip", () => {
  it("reads `JSON.parse(JSON.stringify(x))` as a copy, checked against the JSON form of `x`", () => {
    expect(findings("input-roundtrip")).toEqual([
      {
        kind: "problem",
        at: "JSON.parse(JSON.stringify(audit)) as Audit",
        message:
          "`JSON.parse(JSON.stringify(audit))` is used as `Audit`, but `createdAt` is a `Date` in `audit`, and a string after the JSON round trip",
        hint: "type the copy as the JSON form of `audit`, or convert that property back after parsing",
      },
      {
        kind: "problem",
        at: "JSON.parse(JSON.stringify(draft)) as Note",
        message:
          "`JSON.parse(JSON.stringify(draft))` is used as `Note`, but `note` can be `undefined` in `draft`, and the JSON round trip leaves it out",
        hint: "type the copy as the JSON form of `draft`, or convert that property back after parsing",
      },
    ]);
  });
});

describe("node/external-data-not-validated: sources the config declares", () => {
  /** A project with two packages: a cache client and an HTTP client. */
  function project(): string {
    const dir = mkdtempSync(path.join(tmpdir(), "stateward-external-"));
    const write = (file: string, text: string): void => {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      writeFileSync(path.join(dir, file), text);
    };
    write(
      "tsconfig.json",
      '{ "compilerOptions": { "strict": true, "module": "NodeNext", "noEmit": true, "types": [] }, "include": ["*.ts"] }\n',
    );
    write(
      "node_modules/cache-client/package.json",
      '{ "name": "cache-client", "version": "1.0.0", "types": "index.d.ts" }\n',
    );
    write(
      "node_modules/cache-client/index.d.ts",
      [
        "export declare class Redis {",
        "  hgetall(key: string): Promise<Record<string, string>>;",
        "  ttl(key: string): Promise<number>;",
        "}",
        "",
      ].join("\n"),
    );
    write(
      "node_modules/http-client/package.json",
      '{ "name": "http-client", "version": "1.0.0", "types": "index.d.ts" }\n',
    );
    write(
      "node_modules/http-client/index.d.ts",
      [
        "export interface Response<T = any> { data: T; status: number }",
        "export declare function get(url: string): Promise<Response>;",
        "",
      ].join("\n"),
    );
    write(
      "app.ts",
      [
        'import { Redis } from "cache-client";',
        'import { get } from "http-client";',
        "",
        "type Session = { user: string };",
        "type Order = { id: string };",
        "",
        "function isSession(value: unknown): value is Session {",
        '  return typeof value === "object" && value !== null && "user" in value;',
        "}",
        "",
        "export async function session(redis: Redis, key: string): Promise<Session> {",
        "  return (await redis.hgetall(key)) as Session;",
        "}",
        "",
        "export async function checked(redis: Redis, key: string): Promise<Session | null> {",
        "  const raw: unknown = await redis.hgetall(key);",
        "  return isSession(raw) ? raw : null;",
        "}",
        "",
        "export async function order(url: string): Promise<Order> {",
        "  const response = await get(url);",
        "  return response.data as Order;",
        "}",
        "",
        "export async function status(url: string): Promise<number> {",
        "  const response = await get(url);",
        "  return response.status as 200 | 404;",
        "}",
        "",
      ].join("\n"),
    );
    return dir;
  }

  function externals(facts: PackageFactsInput): Shown[] {
    const dir = project();
    try {
      const parsed = parseConfig(
        { plugins: [node()], preset: "recommended", addons: ADDONS, facts },
        dir,
      );
      if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
      const result = createChecker({ config: parsed.value, cwd: dir, cache: false }).check();
      const ours = result.findings.filter((finding) => finding.ruleId === RULE);
      expectMessageStandard(ours);
      return shown(ours);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("reads a call's result and a property the facts mark `external` like `JSON.parse`", () => {
    const found = externals({
      "cache-client": { "Redis.hgetall": { external: true } },
      "http-client": { "Response.data": { external: true } },
    });
    expect(found.map((one) => [one.at, one.message])).toEqual([
      [
        "await redis.hgetall(key)",
        "the result of `redis.hgetall()` is used as `Session` without validation",
      ],
      ["response.data", "`response.data` is used as `Order` without validation"],
    ]);
  });

  it("names no package itself: without the facts, the same code is not reported", () => {
    expect(externals({})).toEqual([]);
  });

  it("does not apply facts stated for other versions of the package: the read is not checked", () => {
    const found = externals({
      "cache-client": { "@versions": "^9.0.0", "Redis.hgetall": { external: true } },
    });
    expect(found.map((one) => [one.kind, one.at, one.message])).toEqual([
      [
        "unknown",
        "redis.hgetall(key)",
        "not checked: whether `redis.hgetall()` is data from outside: the facts stated for `cache-client` are for `^9.0.0`; the project has `1.0.0`",
      ],
    ]);
  });

  it("refuses an `external` fact that is not `true`", () => {
    const parsed = parseConfig(
      { plugins: [node()], facts: { "cache-client": { "Redis.get": { external: "yes" } } } },
      tmpdir(),
    );
    expect(parsed.ok ? [] : parsed.errors).toEqual([
      'facts["cache-client"]["Redis.get"].external must be true (leave it out for a value the program creates)',
    ]);
  });
});

describe("node/external-data-not-validated: an add-on", () => {
  it("is off under `recommended` until `node/external-data-not-validated` is listed", () => {
    const { findings } = checkFixture(fixture("input-casts"), [node()]);
    expect(findings.filter((one) => one.ruleId === "node/external-data-not-validated")).toEqual([]);
  });
});
