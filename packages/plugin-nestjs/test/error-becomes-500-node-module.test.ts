import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { check, loadAllRules, parseConfig } from "@stateward/core/internal";
import { expectMessageStandard } from "@stateward/core/testing";
import { errors } from "@stateward/plugin-errors";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { nestjs } from "../src/index.js";
import { fixture, shown } from "./helpers.js";

// A `facts` key resolves through the type checker to a symbol (0041): `path` and `node:path` meet
// at one `join`, whichever of the two `@types/node` declares the members in, and for every import
// form. The hint names the call as the file imports it, and its line, pasted, applies to every
// route. A platform class other than `Error` is left out only when a call into the platform gives
// it, never when a package's facts state it.

const RULE = "nestjs/error-becomes-500";
// R132: by default a package call no `facts` line states is counted apart, not "not checked";
// these tests read the per-route finding and its hint, so they ask for it.
const NOT_CHECKED = {
  "nestjs/error-becomes-500": ["error", { unstatedCalls: "not-checked" }],
} as const;
/** `@types/node` 22 and later: the members in `node:path`, `path` re-exports them. */
const current = fixture("error500-node-module");
/** `@types/node` 20 and earlier: the members in `path`, `node:path` re-exports them. */
const old = fixture("error500-node-module-old");
const text = (file: string): string => readFileSync(file, "utf8");

const CURRENT_PATH = `declare module "node:path" {
  namespace path {
    function join(...paths: string[]): string;
    const posix: typeof path;
  }
  export = path;
}
declare module "path" {
  import path = require("node:path");
  export = path;
}
`;

const OLD_PATH = `declare module "path" {
  namespace path {
    interface PlatformPath {
      join(...paths: string[]): string;
      readonly posix: PlatformPath;
    }
  }
  const path: path.PlatformPath;
  export = path;
}
declare module "node:path" {
  import path = require("path");
  export = path;
}
`;

const GLOBALS = `/// <reference path="path.d.ts" />
declare class URL {
  constructor(input: string, base?: string);
  readonly href: string;
}
`;

function writeNodeTypes(dir: string, paths: string): void {
  const types = path.join(dir, "node_modules", "@types", "node");
  mkdirSync(types, { recursive: true });
  writeFileSync(
    path.join(types, "package.json"),
    '{ "name": "@types/node", "version": "22.0.0", "types": "index.d.ts" }\n',
  );
  writeFileSync(path.join(types, "index.d.ts"), GLOBALS);
  writeFileSync(path.join(types, "path.d.ts"), paths);
}

beforeAll(async () => {
  await loadAllRules([errors()]);
  writeNodeTypes(current, CURRENT_PATH);
  writeNodeTypes(old, OLD_PATH);
  // The same routes, checked with the other declaration style.
  writeFileSync(path.join(old, "app.ts"), text(path.join(current, "app.ts")));
});

afterAll(() => {
  rmSync(path.join(current, "node_modules"), { recursive: true, force: true });
  rmSync(path.join(old, "node_modules"), { recursive: true, force: true });
  rmSync(path.join(old, "app.ts"), { force: true });
});

type Seen = { kind: string; at: string; message: string; hint: string };

/** The config's `facts`, as written: `parseConfig` checks them. */
type Facts = Readonly<Record<string, unknown>>;

function isFacts(value: unknown): value is Facts {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function run(dir: string, facts: Facts): { found: Seen[]; notes: readonly string[] } {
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
  const notes = [...(result.notes?.unmatchedFacts ?? []), ...(result.notes?.factsNotChecked ?? [])];
  return {
    found: shown(ours, text).map(({ kind, at, message, hint }) => ({ kind, at, message, hint })),
    notes,
  };
}

/** The `facts` object a hint gives, as the config takes it. */
function factsOfHint(hint: string): Facts {
  const written = /`facts: (\{.*\})`/.exec(hint)?.[1];
  if (written === undefined) throw new Error(`no facts line in: ${hint}`);
  // The line is written as code: its names that are identifiers are not quoted.
  const parsed: unknown = JSON.parse(written.replace(/([{,] )([A-Za-z_$][\w$]*): /g, '$1"$2": '));
  if (!isFacts(parsed)) throw new Error(`not an object: ${written}`);
  return parsed;
}

/** Each route that calls `join`: its handler, its path, the call as written and its module. */
const ROUTES = [
  ["bare", "/files/bare", "bare.join", "path"],
  ["bareNamespace", "/files/bare-namespace", "bareSpace.join", "path"],
  ["prefixed", "/files/prefixed", "prefixed.join", "node:path"],
  ["prefixedNamespace", "/files/prefixed-namespace", "prefixedSpace.join", "node:path"],
  ["bareNamed", "/files/bare-named", "bareJoin", "path"],
  ["prefixedNamed", "/files/prefixed-named", "prefixedJoin", "node:path"],
  ["required", "/files/required", "required.join", "path"],
  ["prefixedRequired", "/files/prefixed-required", "prefixedRequired.join", "node:path"],
] as const;

const notChecked = (at: string, route: string, reason: string, hint: string): Seen => ({
  kind: "unknown",
  at,
  message: `not checked: whether \`GET ${route}\` answers 500: ${reason}`,
  hint,
});
const problem = (at: string, name: string, route: string): Seen => ({
  kind: "problem",
  at,
  message: `\`${name}\` reaches \`GET ${route}\` with no HTTP status, so NestJS answers 500 Internal Server Error`,
  hint: `throw an \`HttpException\` subclass instead (for example \`UnprocessableEntityException\`)${
    name === "Error"
      ? ""
      : `, or add an exception filter with \`@Catch(${name})\` that maps it to a status`
  }`,
});
/** The version of `@nestjs/config` installed with the pack. */
const CONFIG_VERSION = "12.1.1";
const QUIET_SETTING = { "@nestjs/config": { "ConfigService.get": { throws: [] } } };

describe.each([
  { style: "members in `node:path`", dir: current },
  { style: "members in `path`", dir: old },
])("nestjs/error-becomes-500: a call into Node's `path` module ($style)", ({ dir }) => {
  const hintFor = (module: string): string =>
    `state what it throws in the config: \`facts: { "${module}": { join: { throws: ["ErrorClass"] } } }\``;
  const unread = ROUTES.map(([at, route, call, module]) =>
    notChecked(at, route, `\`${call}\` (${module}: its errors are not stated)`, hintFor(module)),
  );

  it("is not checked without facts, and the hint names the call as the file imports it", () => {
    const { found } = run(dir, QUIET_SETTING);
    expect(found).toEqual(unread);
  });

  it("suggests the name the hint gives, not another path to the same function", () => {
    // `posix.join` reaches the same declaration as `join`; the hint names it `join`.
    const { notes } = run(dir, { path: { "path.join": { throws: [] } }, ...QUIET_SETTING });
    expect(notes).toEqual(["`path` has no function `path.join`; did you mean `join`?"]);
  });

  it.each(ROUTES.map(([at]) => at))(
    "applies the hint's line of the route `%s` as pasted, to every import of the module",
    (at) => {
      const hint = unread.find((one) => one.at === at)?.hint ?? "";
      const { found, notes } = run(dir, { ...factsOfHint(hint), ...QUIET_SETTING });
      // `ErrorClass` as written is a class stateward does not know: the finding changes to say so.
      expect(found.map((one) => one.message)).toEqual(
        ROUTES.map(
          ([, route]) =>
            `not checked: whether \`GET ${route}\` answers 500: what \`ErrorClass\` extends is not known`,
        ),
      );
      expect(notes).toEqual([]);
    },
  );

  it.each(["path", "node:path"])("takes `%s` as the key, for every import", (module) => {
    const { found, notes } = run(dir, {
      [module]: { join: { throws: ["Error"] } },
      ...QUIET_SETTING,
    });
    expect(found).toEqual(ROUTES.map(([at, route]) => problem(at, "Error", route)));
    expect(notes).toEqual([]);
    // `throws: []` checks the routes: nothing reaches them.
    expect(run(dir, { [module]: { join: { throws: [] } }, ...QUIET_SETTING }).found).toEqual([]);
  });

  it("warns of a name the module does not have, and keeps the routes not checked", () => {
    const { found, notes } = run(dir, { path: { "Path.join": { throws: [] } }, ...QUIET_SETTING });
    expect(notes).toEqual(["`path` has no function `Path.join`; did you mean `join`?"]);
    expect(found).toEqual(unread);
  });

  it("leaves out a platform class other than `Error` from a call into Node's module", () => {
    // `path.join`'s `TypeError` is a check of its arguments, as `new URL`'s is.
    const { found } = run(dir, { path: { join: { throws: ["TypeError"] } }, ...QUIET_SETTING });
    expect(found).toEqual([]);
  });
});

describe("nestjs/error-becomes-500: a platform class a package's facts state", () => {
  const PATH_QUIET = { path: { join: { throws: [] } } };

  it("reports the class the config states for the package's function", () => {
    const { found } = run(current, {
      ...PATH_QUIET,
      "@nestjs/config": {
        "@versions": CONFIG_VERSION,
        "ConfigService.get": { throws: ["TypeError"] },
      },
    });
    expect(found).toEqual([problem("setting", "TypeError", "/files/setting")]);
    const error = run(current, {
      ...PATH_QUIET,
      "@nestjs/config": { "@versions": CONFIG_VERSION, "ConfigService.get": { throws: ["Error"] } },
    });
    expect(error.found).toEqual([problem("setting", "Error", "/files/setting")]);
  });

  it("leaves out the `TypeError` of `new URL`, a call into the platform", () => {
    // Twin: the route `link` calls `new URL(text)`; it has no finding here or in the runs above.
    const { found } = run(current, { ...PATH_QUIET, ...QUIET_SETTING });
    expect(found).toEqual([]);
  });
});
