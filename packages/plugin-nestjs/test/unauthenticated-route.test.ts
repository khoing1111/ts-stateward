import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  applyBaseline,
  check as checkProject,
  parseConfig,
  readBaseline,
} from "@stateward/core/internal";
import type { PackageFactsInput } from "@stateward/core";
import { expectMessageStandard } from "@stateward/core/testing";
import { describe, expect, it } from "vitest";
import { nestjs } from "../src/index.js";
import { fixture, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

const ID = "nestjs/convention/unauthenticated-route";
const dir = fixture("guards-passport-stated");

function found(facts: PackageFactsInput): Shown[] {
  const parsed = parseConfig({ preset: "recommended", plugins: [nestjs()], facts }, dir);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  const result = checkProject({ config: parsed.value, cwd: dir });
  const ours = result.findings.filter((one) => one.ruleId === ID);
  expectMessageStandard(ours);
  return shown(ours, (file) => readFileSync(file, "utf8"));
}

describe("nestjs/convention/unauthenticated-route: Passport's AuthGuard", () => {
  it("is not stated by its name: not checked once for the guard, with the line to add", () => {
    const [unknown, ...rest] = found({});
    expect(unknown).toEqual({
      kind: "unknown",
      file: "app.ts",
      at: 'AuthGuard("jwt")',
      message:
        "not checked: whether `AuthGuard` authenticates: it is declared in `@nestjs/passport`, and no `facts` line says so",
      hint: 'state whether `AuthGuard` authenticates in the config: `facts: { "@nestjs/passport": { "@versions": "12.0.2", AuthGuard: { authenticates: true } } }` (`false` when it does not)',
    });
    // Both routes it guards are left alone; the route with no guard at all is reported.
    expect(rest.map((one) => [one.kind, one.at])).toEqual([["problem", "open"]]);
  });

  it("covers the routes it guards once the config states `authenticates: true`", () => {
    const stated = found({ "@nestjs/passport": { AuthGuard: { authenticates: true } } });
    expect(stated.map((one) => [one.kind, one.at])).toEqual([["problem", "open"]]);
  });

  it("does not cover them when the config states `authenticates: false`", () => {
    const stated = found({ "@nestjs/passport": { AuthGuard: { authenticates: false } } });
    expect(stated.map((one) => [one.kind, one.at])).toEqual([
      ["problem", "mine"],
      ["problem", "local"],
      ["problem", "open"],
    ]);
  });
});

describe("nestjs/convention/unauthenticated-route: the id it had before", () => {
  const old = "nestjs/unauthenticated-route";
  const oldDir = fixture("guards-old-id");

  function run(rules: Record<string, string> = {}) {
    const parsed = parseConfig({ preset: "recommended", plugins: [nestjs()], rules }, oldDir);
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    return { config: parsed.value, result: checkProject({ config: parsed.value, cwd: oldDir }) };
  }

  it("is read in the config, with the rename notice", () => {
    const { config, result } = run({ [old]: "warning" });
    expect(config.rules).toEqual({ [ID]: "warning" });
    expect(config.warnings).toEqual([
      "`nestjs/unauthenticated-route` is now `nestjs/convention/unauthenticated-route`; rename it in your config",
    ]);
    const open = result.findings.filter((one) => one.ruleId === ID && one.kind === "problem");
    expect(open.map((one) => one.kind === "problem" && one.severity)).toEqual(["warning"]);
  });

  it("still covers a finding with an ignore comment, which offers the new id", () => {
    const { result } = run();
    expect(result.ignored?.map((entry) => entry.finding.ruleId)).toEqual([ID]);
    expect(
      result.findings.filter((one) => one.kind === "problem").map((one) => one.message),
    ).toEqual([
      "ignore comment names a rule by its old id",
      "`GET /items/open` has no guard stated as authenticating and is not marked public",
    ]);
  });

  it("matches a baseline entry written under the old id", () => {
    const { config, result } = run();
    // An entry of a renamed rule is matched by its rule and file (its fingerprint hashed the old id).
    const baseline = {
      ruleId: old,
      file: "app.ts",
      fingerprint: "5f0c1e2d3a4b6c7d",
      message: "`GET /items/open` has no authentication guard and is not marked public",
    };
    writeFileSync(
      path.join(oldDir, "stateward.baseline.json"),
      JSON.stringify({ version: 2, findings: [baseline] }),
    );
    try {
      const view = applyBaseline(readBaseline(config), result, {
        configDir: oldDir,
        readText: (file) => readFileSync(file, "utf8"),
        ran: new Set([ID]),
      });
      expect(view.baselined).toHaveLength(1);
    } finally {
      rmSync(path.join(oldDir, "stateward.baseline.json"), { force: true });
    }
  });
});

describe("nestjs/convention/unauthenticated-route: nothing stated", () => {
  const nothing = fixture("guards-passport-only");

  function run(extra: Record<string, unknown>): Shown[] {
    const parsed = parseConfig({ preset: "recommended", plugins: [nestjs()], ...extra }, nothing);
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const result = checkProject({ config: parsed.value, cwd: nothing });
    const ours = result.findings.filter((one) => one.ruleId === ID);
    expectMessageStandard(ours);
    return shown(ours, (file) => readFileSync(file, "utf8"));
  }

  const ONCE = [
    {
      kind: "unknown",
      file: "app.ts",
      at: "NestFactory.create(AppModule)",
      message:
        "not checked: whether routes are authenticated: no guard is stated as authenticating",
      hint: "mark a guard with `__authenticates`, or add `authenticates: true` for a package guard in `facts`",
    },
  ];

  it("is silent by default", () => {
    expect(run({})).toEqual([]);
  });

  it("says so once for the project when the config turns it on by its id", () => {
    expect(run({ rules: { [ID]: "error" } })).toEqual(ONCE);
  });

  it("says so once for the project with `conventions: true`", () => {
    expect(run({ conventions: true })).toEqual(ONCE);
  });

  it("names an `authenticates` line that applies to no guard, and why", () => {
    expect(
      run({
        rules: { [ID]: "error" },
        facts: { "@acme/absent-kit": { TicketGuard: { authenticates: true } } },
      }),
    ).toEqual([
      {
        kind: "unknown",
        file: "app.ts",
        at: "NestFactory.create(AppModule)",
        message:
          'not checked: `"@acme/absent-kit": { TicketGuard: { authenticates: true } }` in `facts` does not load: `@acme/absent-kit` has no types in the project',
        hint: "install `@acme/absent-kit` in the project, with its types",
      },
    ]);
  });

  it("names each `authenticates` line that applies to no guard", () => {
    const messages = run({
      rules: { [ID]: "error" },
      facts: {
        "@acme/absent-kit": { TicketGuard: { authenticates: true } },
        "@nestjs/common": { NoSuchGuard: { authenticates: true } },
      },
    }).map((one) => one.message);
    expect(messages).toEqual([
      'not checked: `"@acme/absent-kit": { TicketGuard: { authenticates: true } }` in `facts` does not load: `@acme/absent-kit` has no types in the project',
      'not checked: `"@nestjs/common": { NoSuchGuard: { authenticates: true } }` in `facts` does not load: `@nestjs/common` exports no `NoSuchGuard`',
    ]);
  });

  it("names a line that does not load when a guard is stated too", () => {
    const dir = fixture("guards-correct");
    const parsed = parseConfig(
      {
        preset: "recommended",
        plugins: [nestjs()],
        facts: { "@acme/absent-kit": { TicketGuard: { authenticates: true } } },
      },
      dir,
    );
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const result = checkProject({ config: parsed.value, cwd: dir });
    const ours = result.findings.filter((one) => one.ruleId === ID);
    expectMessageStandard(ours);
    expect(
      ours.filter((one) => one.message.includes("does not load")).map((one) => one.message),
    ).toEqual([
      'not checked: `"@acme/absent-kit": { TicketGuard: { authenticates: true } }` in `facts` does not load: `@acme/absent-kit` has no types in the project',
    ]);
  });
});

describe("nestjs/convention/unauthenticated-route: `asked` is set by stateward only", () => {
  it("is not accepted from the config", () => {
    const parsed = parseConfig(
      { preset: "recommended", plugins: [nestjs()], rules: { [ID]: ["error", { asked: true }] } },
      dir,
    );
    expect(parsed.ok ? [] : parsed.errors).toEqual([
      `rules["${ID}"] takes no options, got "asked"`,
    ]);
  });
});
