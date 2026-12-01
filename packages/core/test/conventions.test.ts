import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";
import { applyBaseline, check, parseConfig, readBaseline, ruleSetting } from "../src/internal.js";
import type { Config, Plugin, Rule, RuleInfo } from "../src/internal.js";

/*
 * A convention rule (tier `convention`, id `<pack>/convention/<rule>`) checks a team convention,
 * not a fact about the code (R129). No preset turns it on: `conventions: true` turns on every one
 * of the loaded packs, and its id under `rules` turns on one. A boolean option marked
 * `convention` is on with `conventions: true` too.
 */

class ConventionsTestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConventionsTestError";
  }
}

type FileCheck = Extract<Rule, { kind: "file" }>["check"];

function rule(
  meta: Partial<RuleInfo> = {},
  check: FileCheck = () => {
    // Reports nothing: most tests are about settings.
  },
): Rule {
  return {
    kind: "file",
    meta: {
      description: "d",
      defaultSeverity: "warning",
      tier: "core",
      group: "queries",
      explain: "d",
      ...meta,
    },
    check,
  };
}

const CONVENTION = "convention/sql-text";
const pack: Plugin = {
  name: "db",
  description: "db",
  rules: {
    "page-order": rule({
      options: {
        strictTables: {
          kind: "boolean",
          default: false,
          convention: true,
          description: "also check tables",
        },
        loose: { kind: "boolean", default: false, description: "loose" },
      },
    }),
    [CONVENTION]: rule({ tier: "convention" }, (ctx) => {
      for (const statement of ctx.sourceFile.statements) {
        if (ts.isVariableStatement(statement)) {
          ctx.report({ node: statement, message: "`a` is built from text", hint: "pass it" });
        }
      }
    }),
  },
  renamed: { "db/sql-text": `db/${CONVENTION}` },
};

function configOf(extra: Record<string, unknown> = {}): Config {
  const parsed = parseConfig({ plugins: [pack], preset: "recommended", ...extra }, "/w");
  if (!parsed.ok) throw new ConventionsTestError(parsed.errors.join("\n"));
  return parsed.value;
}

function settingOf(config: Config, key: string, file?: string): string {
  const found = pack.rules[key];
  if (found === undefined) throw new ConventionsTestError(`no rule ${key}`);
  return ruleSetting(config, "db", key, found.meta, file);
}

describe("a convention rule", () => {
  it("is off in every preset, and under its group", () => {
    expect(settingOf(configOf(), CONVENTION)).toBe("off");
    expect(settingOf(configOf({ preset: "strict" }), CONVENTION)).toBe("off");
    expect(settingOf(configOf({ groups: { "db/queries": "error" } }), CONVENTION)).toBe("off");
    expect(settingOf(configOf({ groups: { "db/queries": "error" } }), "page-order")).toBe("error");
  });

  it("is on at its severity with `conventions: true`, and its group or id still set it", () => {
    expect(settingOf(configOf({ conventions: true }), CONVENTION)).toBe("warning");
    expect(
      settingOf(configOf({ conventions: true, groups: { "db/queries": "error" } }), CONVENTION),
    ).toBe("error");
    expect(
      settingOf(
        configOf({ conventions: true, rules: { [`db/${CONVENTION}`]: "off" } }),
        CONVENTION,
      ),
    ).toBe("off");
  });

  it("is on alone by its id, in the config or an override", () => {
    expect(settingOf(configOf({ rules: { [`db/${CONVENTION}`]: "error" } }), CONVENTION)).toBe(
      "error",
    );
    const config = configOf({
      overrides: [{ files: ["src/sql/**"], rules: { [`db/${CONVENTION}`]: "warning" } }],
    });
    expect(settingOf(config, CONVENTION, "/w/src/sql/a.ts")).toBe("warning");
    expect(settingOf(config, CONVENTION, "/w/src/b.ts")).toBe("off");
  });

  it("keeps working under the id it had before, with the rename notice", () => {
    const config = configOf({ rules: { "db/sql-text": "error" } });
    expect(config.rules).toEqual({ [`db/${CONVENTION}`]: "error" });
    expect(config.warnings).toEqual([
      "`db/sql-text` is now `db/convention/sql-text`; rename it in your config",
    ]);
  });

  it("has an id that says so, and only it does", () => {
    const misnamed = parseConfig(
      { plugins: [{ ...pack, rules: { "sql-text": rule({ tier: "convention" }) } }] },
      "/w",
    );
    expect(misnamed.ok ? [] : misnamed.errors).toEqual([
      'plugin "db": rule "sql-text" has tier "convention", so its key must start with "convention/"',
    ]);
    const core = parseConfig({ plugins: [{ ...pack, rules: { [CONVENTION]: rule() } }] }, "/w");
    expect(core.ok ? [] : core.errors).toEqual([
      'plugin "db": rule "convention/sql-text" starts with "convention/", so its tier must be "convention"',
    ]);
  });
});

describe("a convention rule marked `whenStated`", () => {
  const STATED = "convention/stated-guard";
  const stated: Plugin = {
    ...pack,
    rules: { ...pack.rules, [STATED]: rule({ tier: "convention", whenStated: true }) },
  };

  function settingWith(extra: Record<string, unknown> = {}): string {
    const parsed = parseConfig({ plugins: [stated], preset: "recommended", ...extra }, "/w");
    if (!parsed.ok) throw new ConventionsTestError(parsed.errors.join("\n"));
    const found = stated.rules[STATED];
    if (found === undefined) throw new ConventionsTestError("no rule");
    return ruleSetting(parsed.value, "db", STATED, found.meta);
  }

  it("is on at its severity without `conventions: true`; the config can turn it off by its id", () => {
    expect(settingWith()).toBe("warning");
    expect(settingWith({ conventions: true })).toBe("warning");
    expect(settingWith({ rules: { [`db/${STATED}`]: "off" } })).toBe("off");
    // The others stay off.
    expect(settingOf(configOf(), CONVENTION)).toBe("off");
  });

  it("is only for the tier `convention`", () => {
    const broken = parseConfig(
      { plugins: [{ ...pack, rules: { "page-order": rule({ whenStated: true }) } }] },
      "/w",
    );
    expect(broken.ok ? [] : broken.errors).toEqual([
      'plugin "db": rule "page-order".meta.whenStated must be true, and only on a rule of tier "convention"',
    ]);
  });
});

describe("an option marked convention", () => {
  it("is true with `conventions: true` unless the config sets it; other options keep their default", () => {
    expect(configOf().ruleOptions["db/page-order"]).toEqual({ strictTables: false, loose: false });
    expect(configOf({ conventions: true }).ruleOptions["db/page-order"]).toEqual({
      strictTables: true,
      loose: false,
    });
    const set = configOf({
      conventions: true,
      rules: { "db/page-order": ["warning", { strictTables: false }] },
    });
    expect(set.ruleOptions["db/page-order"]).toEqual({ strictTables: false, loose: false });
  });

  it("must be a boolean option whose default is false", () => {
    const broken = parseConfig(
      {
        plugins: [
          {
            ...pack,
            rules: {
              "page-order": rule({
                options: {
                  on: { kind: "boolean", default: true, convention: true, description: "on" },
                },
              }),
            },
          },
        ],
      },
      "/w",
    );
    expect(broken.ok ? [] : broken.errors).toEqual([
      'plugin "db": rule "page-order".meta.options.on.convention must be true, on an option whose default is false',
    ]);
  });
});

describe("`conventions` in the config", () => {
  it("is false when left out, and must be true or false", () => {
    expect(configOf().conventions).toBe(false);
    const broken = parseConfig({ plugins: [pack], conventions: "yes" }, "/w");
    expect(broken.ok ? [] : broken.errors).toEqual(["conventions must be true or false"]);
  });
});

describe("a convention rule under the id it had before", () => {
  let dir = "";
  afterEach(() => {
    if (dir !== "") rmSync(dir, { recursive: true, force: true });
    dir = "";
  });

  function project(code: string): string {
    dir = mkdtempSync(path.join(tmpdir(), "stateward-conventions-"));
    writeFileSync(
      path.join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: { strict: true, module: "NodeNext", noEmit: true, types: [] },
        include: ["*.ts"],
      }),
    );
    writeFileSync(path.join(dir, "a.ts"), code);
    return dir;
  }

  function on(cwd: string): Config {
    const parsed = parseConfig({ plugins: [pack], preset: "recommended", conventions: true }, cwd);
    if (!parsed.ok) throw new ConventionsTestError(parsed.errors.join("\n"));
    return parsed.value;
  }

  it("is still covered by an ignore comment, which offers the new id", () => {
    const cwd = project("// stateward-ignore db/sql-text: fixed text\nexport const a = 1;\n");
    const result = check({ config: on(cwd), cwd });
    expect(result.ignored?.map((entry) => entry.finding.ruleId)).toEqual([`db/${CONVENTION}`]);
    expect(result.findings.map((one) => (one.kind === "problem" ? one.message : ""))).toEqual([
      "`db/sql-text` is now `db/convention/sql-text`; rename it in this ignore",
    ]);
  });

  it("matches a baseline entry written under the old id, by rule, file and count", () => {
    const cwd = project("export const a = 1;\n");
    const config = on(cwd);
    const result = check({ config, cwd });
    expect(result.findings).toHaveLength(1);
    const old = {
      ruleId: "db/sql-text",
      file: "a.ts",
      fingerprint: "5f0c1e2d3a4b6c7d",
      message: "m",
    };
    writeFileSync(
      path.join(cwd, "stateward.baseline.json"),
      JSON.stringify({ version: 2, findings: [old] }),
    );
    const view = applyBaseline(readBaseline(config), result, {
      configDir: cwd,
      readText: (file) => readFileSync(file, "utf8"),
      ran: new Set([`db/${CONVENTION}`]),
    });
    expect([view.fresh.findings, view.baselined.length]).toEqual([[], 1]);
  });
});
