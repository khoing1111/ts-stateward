import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { check, parseConfig } from "../src/internal.js";
import type { Rule } from "../src/internal.js";
import { meta, plugin } from "./probe-plugin.js";

const temporary: string[] = [];
afterEach(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(dir: string, file: string, text: string): void {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), text);
}

/** The files, relative to `dir`, that the default settings give the rules. */
function checkedFiles(tsconfigExclude: readonly string[]): string[] {
  const dir = mkdtempSync(path.join(tmpdir(), "stateward-files-"));
  temporary.push(dir);
  write(
    dir,
    "tsconfig.json",
    JSON.stringify({
      compilerOptions: { strict: true },
      include: ["src", "test"],
      exclude: tsconfigExclude,
    }),
  );
  for (const file of [
    "src/app.ts",
    "src/legacy/old.ts",
    "src/thing.testing.ts",
    "src/__scenarios__/a.ts",
    "src/__fixtures__/b.ts",
    "src/__mocks__/c.ts",
    "src/thing.test.ts",
    // NestJS's end-to-end tests (vendure packages/core/e2e/*.e2e-spec.ts).
    "test/app.e2e-spec.ts",
    "src/e2e/helpers.ts",
    // Twenty's integration tests (test/integration/**/*.integration-spec.ts).
    "test/integration/users.integration-spec.ts",
    // A name that only ends in `spec` is not a test.
    "src/openapi-spec.ts",
  ]) {
    write(dir, file, "export const value = 1;\n");
  }
  const seen: string[] = [];
  const rule: Rule = {
    kind: "file",
    meta,
    check: (ctx) => {
      seen.push(path.relative(dir, ctx.file).split(path.sep).join("/"));
    },
  };
  const parsed = parseConfig({ preset: "recommended", plugins: [plugin({ seen: rule })] }, dir);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  check({ config: parsed.value, cwd: dir });
  return seen.sort();
}

describe("the files checked by default", () => {
  it("skips tests, end-to-end tests, test helpers, scenarios, fixtures and mocks", () => {
    expect(checkedFiles([])).toEqual(["src/app.ts", "src/legacy/old.ts", "src/openapi-spec.ts"]);
  });

  it("also skips what the project's tsconfig excludes", () => {
    expect(checkedFiles(["src/legacy"])).toEqual(["src/app.ts", "src/openapi-spec.ts"]);
  });
});

/** The files a run checks, and its notes, in a project with `files` (relative path to text). */
function runIn(
  files: Readonly<Record<string, string>>,
  exclude?: readonly string[],
): { seen: string[]; unread: readonly string[] } {
  const dir = mkdtempSync(path.join(tmpdir(), "stateward-runner-"));
  temporary.push(dir);
  write(
    dir,
    "tsconfig.json",
    JSON.stringify({ compilerOptions: { strict: true }, include: ["src"] }),
  );
  write(dir, "src/app.ts", "export const value = 1;\n");
  for (const [file, text] of Object.entries(files)) write(dir, file, text);
  const seen: string[] = [];
  const rule: Rule = {
    kind: "file",
    meta,
    check: (ctx) => {
      seen.push(path.relative(dir, ctx.file).split(path.sep).join("/"));
    },
  };
  const parsed = parseConfig(
    {
      preset: "recommended",
      plugins: [plugin({ seen: rule })],
      ...(exclude === undefined ? {} : { exclude }),
    },
    dir,
  );
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  const result = check({ config: parsed.value, cwd: dir });
  return {
    seen: seen.sort(),
    unread: (result.notes?.unreadTestConfigs ?? []).map((file) => path.relative(dir, file)),
  };
}

// insight-service (batch 1, #1): its tests are `*.db-spec.ts`, named by its own Jest config.
const dbSpec = "export const repo = { reset() {} };\n";

describe("the test files the project's test runner names", () => {
  it("skips the files Jest's `testRegex` in package.json names", () => {
    const run = runIn({
      "package.json": JSON.stringify({ jest: { testRegex: ".*\\.db-spec\\.ts$" } }),
      "src/users.db-spec.ts": dbSpec,
      "src/users.db.ts": dbSpec,
    });
    expect(run).toEqual({ seen: ["src/app.ts", "src/users.db.ts"], unread: [] });
  });

  it("skips the files `testMatch` names in jest.config.ts, read from its literals", () => {
    const run = runIn({
      "jest.config.ts": [
        'import type { Config } from "jest";',
        "const testMatch = ['<rootDir>/src/**/*.db-spec.ts'];",
        "export default { testMatch, testEnvironment: 'node' } satisfies Config;",
      ].join("\n"),
      "src/users.db-spec.ts": dbSpec,
      "src/users.db.ts": dbSpec,
    });
    expect(run).toEqual({ seen: ["src/app.ts", "src/users.db.ts"], unread: [] });
  });

  it("skips the files Vitest's `test.include` names", () => {
    const run = runIn({
      "vitest.config.ts": [
        'import { defineConfig } from "vitest/config";',
        "export default defineConfig({ test: { include: ['src/**/*.db-spec.ts'] } });",
      ].join("\n"),
      "src/users.db-spec.ts": dbSpec,
      "src/users.db.ts": dbSpec,
    });
    expect(run).toEqual({ seen: ["src/app.ts", "src/users.db.ts"], unread: [] });
  });

  it("checks the files of a config whose globs are computed, and names the config", () => {
    const run = runIn({
      "jest.config.ts": [
        "const kinds = ['db-spec'];",
        "export default { testMatch: kinds.map((kind) => `**/*.${kind}.ts`) };",
      ].join("\n"),
      "src/users.db-spec.ts": dbSpec,
    });
    expect(run).toEqual({
      seen: ["src/app.ts", "src/users.db-spec.ts"],
      unread: ["jest.config.ts"],
    });
  });

  it("does not name a Vite config that sets no tests", () => {
    const run = runIn({
      "vite.config.ts": "export default (env: { mode: string }) => ({ base: env.mode });\n",
    });
    expect(run).toEqual({ seen: ["src/app.ts"], unread: [] });
  });

  // insight-service re-test (R108, #1): `yarn test:db` runs `jest --config ./test/jest-db.json`.
  const jestDb = JSON.stringify({ rootDir: "..", testRegex: ".*\\.db-spec\\.ts$" });

  it("skips the files of the config a package.json script passes to `jest --config`", () => {
    const run = runIn({
      "package.json": JSON.stringify({
        scripts: { "test:db": "jest --config ./test/jest-db.json" },
      }),
      "test/jest-db.json": jestDb,
      "src/users.db-spec.ts": dbSpec,
      "src/users.db.ts": dbSpec,
    });
    expect(run).toEqual({ seen: ["src/app.ts", "src/users.db.ts"], unread: [] });
  });

  it("reads `-c` and `--config=` through yarn, npx and pnpm exec, and Vitest's config", () => {
    const run = runIn({
      "package.json": JSON.stringify({
        scripts: {
          a: "NODE_ENV=test yarn jest -c test/jest-db.json --runInBand",
          b: "tsc -b && npx jest --config=test/jest-int.json",
          c: "pnpm exec vitest run --config ./test/vitest.e2e.config.ts",
        },
      }),
      "test/jest-db.json": jestDb,
      "test/jest-int.json": JSON.stringify({
        rootDir: "..",
        testMatch: ["<rootDir>/src/**/*.int.ts"],
      }),
      "test/vitest.e2e.config.ts":
        "export default { test: { root: '..', include: ['src/**/*.e2e.ts'] } };\n",
      "src/users.db-spec.ts": dbSpec,
      "src/users.int.ts": dbSpec,
      "src/users.e2e.ts": dbSpec,
      "src/users.db.ts": dbSpec,
    });
    expect(run).toEqual({ seen: ["src/app.ts", "src/users.db.ts"], unread: [] });
  });

  it("checks the files of a script's config it cannot read, and names it", () => {
    const run = runIn({
      "package.json": JSON.stringify({
        scripts: {
          "test:db": "jest --config ./test/jest-missing.json",
          "test:env": "jest --config $JEST_CONFIG",
        },
      }),
      "src/users.db-spec.ts": dbSpec,
    });
    expect(run).toEqual({
      seen: ["src/app.ts", "src/users.db-spec.ts"],
      unread: ["package.json", "test/jest-missing.json"],
    });
  });

  it("leaves the test runner's files in when the config replaces the default `exclude`", () => {
    const run = runIn(
      {
        "package.json": JSON.stringify({ jest: { testRegex: ".*\\.db-spec\\.ts$" } }),
        "src/users.db-spec.ts": dbSpec,
      },
      ["**/node_modules/**"],
    );
    expect(run).toEqual({ seen: ["src/app.ts", "src/users.db-spec.ts"], unread: [] });
  });
});
