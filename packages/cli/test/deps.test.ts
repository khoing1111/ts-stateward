import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { formatDepsPretty } from "../src/deps.js";
import { main } from "../src/main.js";
import type { CliEnv, ExitCode } from "../src/main.js";

/**
 * `stateward deps` and `stateward cache` on the Errors pack's library-facts fixture: a project
 * whose fake node_modules has a package per source of facts.
 */
const source = fileURLToPath(
  new URL("../../plugin-errors/test/fixtures/library-facts", import.meta.url),
);
const pluginErrors = new URL("../../plugin-errors/dist/index.js", import.meta.url).href;

let base = "";
let project = "";

beforeAll(() => {
  base = mkdtempSync(path.join(tmpdir(), "stateward-deps-"));
  project = path.join(base, "app");
  cpSync(source, project, { recursive: true });
  cpSync(path.join(source, "packages"), path.join(project, "node_modules"), { recursive: true });
  rmSync(path.join(project, "packages"), { recursive: true, force: true });
  // A package whose commands are declared on another interface than its client class.
  const cmd = path.join(project, "node_modules", "cmd-lib");
  mkdirSync(path.join(cmd, "built"), { recursive: true });
  writeFileSync(
    path.join(cmd, "package.json"),
    '{ "name": "cmd-lib", "version": "1.0.0", "types": "index.d.ts" }',
  );
  writeFileSync(
    path.join(cmd, "index.d.ts"),
    'export { Client } from "./built/client";\nexport type { ClientCommander } from "./built/commander";\n',
  );
  writeFileSync(
    path.join(cmd, "built", "client.d.ts"),
    'import type { ClientCommander } from "./commander";\nexport interface Client extends ClientCommander {}\nexport declare class Client { connect(): void; }\n',
  );
  writeFileSync(
    path.join(cmd, "built", "commander.d.ts"),
    "export interface ClientCommander { hget(key: string): string; hset(key: string): void; del(key: string): void; }\n",
  );
  // The project calls it, so its types are in the program the keys resolve in.
  writeFileSync(
    path.join(project, "src", "cmd.ts"),
    'import type { Client } from "cmd-lib";\nexport function useCmd(client: Client): string {\n  return client.hget("k");\n}\n',
  );
  writeFileSync(
    path.join(project, "stateward.config.mjs"),
    [
      `import { errors } from ${JSON.stringify(pluginErrors)};`,
      "export default {",
      '  preset: "recommended",',
      "  plugins: [errors()],",
      "  facts: {",
      '    "config-lib": { go: { throws: ["ConfigError"] }, later: { rejects: ["ConfigError"] } },',
      '    "cmd-lib": { "Client.hget": { neverRejects: true }, "ClientCommander.hset": { neverRejects: true }, del: { neverRejects: true } },',
      '    "absent-lib": { connect: { neverRejects: true } },',
      "  },",
      "};",
      "",
    ].join("\n"),
  );
});

afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

async function run(
  argv: readonly string[],
  resultsDir?: string,
): Promise<{ code: ExitCode; stdout: string; stderr: string }> {
  let stdout = "";
  let stderr = "";
  const env: CliEnv = {
    cwd: project,
    stdout: (text) => (stdout += text),
    stderr: (text) => (stderr += text),
    color: false,
    ...(resultsDir === undefined ? {} : { cacheDir: () => resultsDir }),
  };
  const code = await main(argv, env);
  return { code, stdout, stderr };
}

describe("stateward deps", { timeout: 30_000 }, () => {
  it("prints each package called, its version, how its facts are known and why the rest is not", async () => {
    const { code, stdout, stderr } = await run(["deps"]);
    expect(stderr).toBe(
      [
        // A key is a name as written from the module (0041): a member's own name is not one.
        // The suggestion is the name the hint gives: the interface that declares `del`.
        "stateward: warning: `cmd-lib` has no function `del`; did you mean `ClientCommander.del`?",
        "stateward: not checked: whether `absent-lib` declares `connect`: the project's types do not load `absent-lib`",
        "",
      ].join("\n"),
    );
    expect(code).toBe(0);
    expect(stdout).toBe(
      [
        "package       version  facts    called  mapped  unknown, and why",
        // Changed by R132: kinds are strict, so a line with only `neverRejects` states no errors.
        "cmd-lib       1.0.0    unknown       1       0  its errors are not stated: ClientCommander.hget; add facts in your config",
        "config-lib    3.0.0    config        2       2",
        "declared-lib  1.2.3    unknown       2       0  its errors are not stated: fetchIt and parse; add facts in your config",
        "inferred-lib  2.0.1    unknown       1       0  its errors are not stated: load; add facts in your config",
        "",
      ].join("\n"),
    );
  });

  it("names the function paths of the unknowns, so each can get a facts line", () => {
    const unknown = ["Redis.get", "Redis.hget", "Redis.set", "Redis.del"].map((name) => ({
      function: name,
      reasons: ["minified"],
    }));
    expect(
      formatDepsPretty([
        { package: "ioredis", version: "5.4.1", facts: "unknown", called: 4, mapped: 0, unknown },
      ]),
    ).toBe(
      [
        "package  version  facts    called  mapped  unknown, and why",
        "ioredis  5.4.1    unknown       4       0  minified: Redis.get, Redis.hget, Redis.set and 1 more; add facts in your config (`stateward deps --format json` lists every one)",
        "",
      ].join("\n"),
    );
  });

  it("prints the same as JSON", async () => {
    const { code, stdout } = await run(["deps", "--format", "json"]);
    expect(code).toBe(0);
    const parsed: unknown = JSON.parse(stdout);
    const rows: unknown =
      typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, "packages") : undefined;
    expect(Array.isArray(rows) ? rows.length : 0).toBe(4);
    expect(Array.isArray(rows) ? rows[3] : undefined).toEqual({
      package: "inferred-lib",
      version: "2.0.1",
      facts: "unknown",
      called: 1,
      mapped: 0,
      unknown: [{ function: "load", reasons: ["its errors are not stated"] }],
    });
  });
});

describe("stateward cache", { timeout: 30_000 }, () => {
  it("shows the project's results cache, and clean removes it", async () => {
    const results = path.join(base, "results");
    await run(["check"], results);
    const stats = await run(["cache", "stats"], results);
    expect(stats.code).toBe(0);
    expect(stats.stdout).toMatch(
      new RegExp(
        `^results cache: ${results.replaceAll("\\", "\\\\")}\\n  1 file, [\\d.]+ (?:bytes|KB) of at most 200\\.0 MB \\(STATEWARD_CACHE_MAX_MB\\)\\n$`,
      ),
    );
    const clean = await run(["cache", "clean"], results);
    expect(clean.code).toBe(0);
    expect(clean.stdout).toMatch(/^removed the results cache .+: 1 file, [\d.]+ (?:bytes|KB)\n$/);
    expect(existsSync(results)).toBe(false);
    const again = await run(["cache", "clean"], results);
    expect(again.stdout).toBe(`the results cache is already empty: ${results}\n`);
  });

  it("takes stats or clean", async () => {
    const { code, stderr } = await run(["cache", "purge"]);
    expect(code).toBe(2);
    expect(stderr).toMatch(
      /^stateward: cache needs "stats" \(show its size\) or "clean" \(delete it\)\n/,
    );
  });
});
