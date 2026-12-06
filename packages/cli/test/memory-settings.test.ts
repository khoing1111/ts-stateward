import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { CheckerSetting } from "@stateward/core/internal";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseArgs } from "../src/args.js";
import { EARLIER_RUNS_ENV } from "../src/heap.js";
import { main } from "../src/main.js";
import type { CliEnv } from "../src/main.js";
import {
  SLICES_ENV,
  RESTARTS_ENV,
  SettingsError,
  checkerStrategyOf,
  restartsOf,
} from "../src/settings.js";
import { renewalLine } from "../src/timing.js";

const example = fileURLToPath(new URL("../../../examples/basic", import.meta.url));

async function run(cwd: string, argv: readonly string[], environment: Record<string, string> = {}) {
  let stdout = "";
  let stderr = "";
  const env: CliEnv = {
    cwd,
    stdout: (text) => (stdout += text),
    stderr: (text) => (stderr += text),
    color: false,
    environment,
  };
  const code = await main(argv, env);
  return { code, stdout, stderr };
}

describe("--slices and --restarts", () => {
  it("are read on check", () => {
    const parsed = parseArgs(["check", "--slices", "files:200", "--restarts", "2"]);
    expect(parsed.ok && parsed.value).toMatchObject({
      kind: "check",
      slices: { files: 200 },
      restarts: 2,
    });
  });

  it("are refused with a message that says what to write", () => {
    const errors = (argv: string[]) => {
      const parsed = parseArgs(argv);
      return parsed.ok ? [] : parsed.errors;
    };
    expect(errors(["check", "--slices", "many"])).toEqual([
      '--slices must be auto, one, files:<n> or heap:<share>, got "many"',
    ]);
    expect(errors(["check", "--slices", "heap:2"])[0]).toContain("from 0.5 to 0.9");
    expect(errors(["check", "--restarts", "12"])).toEqual([
      '--restarts must be a whole number from 0 to 9, got "12"',
    ]);
    expect(errors(["init", "--slices", "one"])[0]).toContain("--slices only applies to");
    // Every command that runs the check engine takes the same options.
    for (const command of ["check", "baseline", "plan", "next", "coverage", "deps", "guarantees"]) {
      const parsed = parseArgs([command, "--slices", "one", "--restarts", "1", "--yes"]);
      expect(parsed.ok).toBe(true);
    }
    expect(errors(["init", "--restarts", "1"])[0]).toContain("--restarts only applies to");
  });
});

describe("where a setting comes from", () => {
  it("slices: the flag wins over the environment, which wins over the config", () => {
    const pick = (
      flag: CheckerSetting | undefined,
      environment: Record<string, string>,
      config: CheckerSetting | undefined,
    ) => checkerStrategyOf({ flag, config, environment });
    expect(pick(undefined, {}, undefined)).toEqual({ kind: "auto" });
    expect(pick(undefined, {}, { heapShare: 0.6 })).toEqual({ kind: "heap", share: 0.6 });
    expect(pick(undefined, { [SLICES_ENV]: "files:100" }, { heapShare: 0.6 })).toEqual({
      kind: "files",
      files: 100,
    });
    expect(pick("one", { [SLICES_ENV]: "files:100" }, { heapShare: 0.6 })).toEqual({
      kind: "one",
    });
    expect(pick(undefined, { [SLICES_ENV]: "" }, "one")).toEqual({ kind: "one" });
  });

  it("restarts: the flag, then the environment, then the config, then 4", () => {
    expect(restartsOf({ flag: undefined, config: undefined, environment: {} })).toBe(4);
    expect(restartsOf({ flag: undefined, config: 1, environment: {} })).toBe(1);
    expect(restartsOf({ flag: undefined, config: 1, environment: { [RESTARTS_ENV]: "0" } })).toBe(
      0,
    );
    expect(restartsOf({ flag: 3, config: 1, environment: { [RESTARTS_ENV]: "0" } })).toBe(3);
  });

  it("refuses a bad environment variable, naming it", () => {
    expect(() =>
      checkerStrategyOf({
        flag: undefined,
        config: undefined,
        environment: { [SLICES_ENV]: "x" },
      }),
    ).toThrow(
      new SettingsError('STATEWARD_SLICES must be auto, one, files:<n> or heap:<share>, got "x"'),
    );
    expect(() =>
      restartsOf({ flag: undefined, config: undefined, environment: { [RESTARTS_ENV]: "11" } }),
    ).toThrow(new SettingsError('STATEWARD_RESTARTS must be a whole number from 0 to 9, got "11"'));
  });
});

describe("check with a checker strategy", { timeout: 60_000 }, () => {
  it("reports the same findings with every strategy and says how many checkers each project used", async () => {
    const findings = async (argv: string[]) => {
      const { stdout } = await run(example, ["check", "--format", "json", ...argv]);
      const parsed: unknown = JSON.parse(stdout);
      if (typeof parsed !== "object" || parsed === null) throw new Error("not JSON");
      const found: unknown = Reflect.get(parsed, "findings");
      return found;
    };
    const one = await findings(["--slices", "one", "--no-cache"]);
    expect(one).toBeDefined();
    for (const strategy of ["auto", "files:1", "heap:0.5"]) {
      expect(await findings(["--slices", strategy, "--no-cache"])).toEqual(one);
    }
  });

  it("--timing says how many type checkers each project used", async () => {
    const few = await run(example, ["check", "--timing", "--slices", "files:1", "--no-cache"]);
    expect(few.stdout).toMatch(
      /^ {2}type checkers used by each project: .*tsconfig\.json [2-9]\d*/m,
    );
    const one = await run(example, ["check", "--timing", "--slices", "one", "--no-cache"]);
    expect(one.stdout).toMatch(/^ {2}type checkers used by each project: .*tsconfig\.json 1$/m);
    expect(one.stdout).toContain("so a rule's type time includes work the rules after it reuse");
  });

  it("exits 2 with a plain message for a bad STATEWARD_SLICES", async () => {
    const { code, stderr } = await run(example, ["check"], { [SLICES_ENV]: "often" });
    expect(code).toBe(2);
    expect(stderr).toContain(
      'stateward: STATEWARD_SLICES must be auto, one, files:<n> or heap:<share>, got "often"',
    );
  });

  it("says a renewal by the heap in one line", () => {
    expect(
      renewalLine(
        {
          tsconfig: "/p/tsconfig.json",
          files: 1234,
          usedBytes: 2_800 * 1_048_576,
          limitBytes: 4_096 * 1_048_576,
        },
        () => "tsconfig.json",
      ),
    ).toBe(
      "stateward: info: new type checker for tsconfig.json after 1,234 files: heap 2,800 MB of 4,096 MB\n",
    );
  });
});

describe("a restarted process", { timeout: 60_000 }, () => {
  let dir = "";
  beforeAll(() => {
    // Inside the package, so the config finds the plugin the way the other tests do.
    dir = mkdtempSync(path.join(fileURLToPath(new URL("..", import.meta.url)), "notes-"));
    writeFileSync(
      path.join(dir, "stateward.config.ts"),
      [
        'import { defineConfig } from "@stateward/core";',
        'import { errors } from "@stateward/plugin-errors";',
        // A line that still names the placeholder class: a warning the config earns on every run.
        'export default defineConfig({ plugins: [errors()], preset: "recommended", facts: { pkg: { run: { throws: ["ErrorClass"] } } } });',
        "",
      ].join("\n"),
    );
    writeFileSync(
      path.join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          strict: true,
          module: "NodeNext",
          moduleResolution: "NodeNext",
          target: "ES2022",
          noEmit: true,
          types: [],
        },
        include: ["*.ts"],
      }),
    );
    writeFileSync(path.join(dir, "a.ts"), "export const a = 1;\n");
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("prints the config's notes once: the first process prints them, a restart does not", async () => {
    const first = await run(dir, ["check", "--no-cache"]);
    expect(first.stderr).toContain("which stands for a class");
    const restarted = await run(dir, ["check", "--no-cache"], { [EARLIER_RUNS_ENV]: "1:5000" });
    expect(restarted.stderr).not.toContain("which stands for a class");
    expect(restarted.code).toBe(first.code);
  });

  it("--timing says how many earlier processes ran out of memory, their time and the total", async () => {
    const { stdout } = await run(dir, ["check", "--timing", "--no-cache"], {
      [EARLIER_RUNS_ENV]: "2:41000",
    });
    expect(stdout).toMatch(
      /^ {2}2 earlier processes ran out of memory \(41,000 ms\); all 3 processes took [\d,]+ ms$/m,
    );
    const plain = await run(dir, ["check", "--timing", "--no-cache"]);
    expect(plain.stdout).not.toContain("earlier process");
  });
});
