import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { check, parseConfig } from "@stateward/core/internal";
import type { Finding, PackageFactsConfig } from "@stateward/core";
import { expectMessageStandard } from "@stateward/core/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { nestjs } from "../src/index.js";
import { unreadKeyHint } from "../src/guard-ignores-class-decorator.js";
import { fixture, relatedOf, shown } from "./helpers.js";

const RULE = "nestjs/guard-ignores-class-decorator";
const dir = fixture("class-decorator");
const lib = path.join(dir, "node_modules", "@acme", "nest-kit");
const text = (file: string): string => readFileSync(file, "utf8");

beforeAll(() => {
  mkdirSync(lib, { recursive: true });
  writeFileSync(
    path.join(lib, "package.json"),
    '{ "name": "@acme/nest-kit", "version": "1.0.0", "types": "index.d.ts" }\n',
  );
  writeFileSync(
    path.join(lib, "index.d.ts"),
    [
      "export declare const ROLES: string;",
      "export declare class KitRolesGuard {",
      "  canActivate(context: unknown): boolean;",
      "}",
      "",
    ].join("\n"),
  );
});

afterAll(() => {
  rmSync(path.join(dir, "node_modules"), { recursive: true, force: true });
});

function findings(facts: PackageFactsConfig = {}): readonly Finding[] {
  const parsed = parseConfig({ preset: "recommended", plugins: [nestjs()], facts }, dir);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  const ours = check({ config: parsed.value, cwd: dir }).findings.filter(
    (one) => one.ruleId === RULE,
  );
  expectMessageStandard(ours);
  return ours;
}

const FIX = (key: string): string =>
  `read the class too: \`reflector.getAllAndOverride(${key}, [context.getHandler(), context.getClass()])\`, or move the decorator to each method`;

describe("nestjs/guard-ignores-class-decorator", () => {
  it("reports a class decorator every guard reads from the handler only, with the routes it misses", () => {
    const found = findings();
    const problems = found.filter((one) => one.kind === "problem");
    expect(shown(problems, text).map(({ at, message, hint }) => ({ at, message, hint }))).toEqual([
      {
        at: '@HasPermissions("issues:read")',
        message:
          "`@HasPermissions(…)` is on the class, but `PermissionGuard` reads `PERMISSIONS` only from the handler, so 2 routes of `IssuesController` run without it",
        hint: FIX("PERMISSIONS"),
      },
      {
        at: '@Scopes(["projects"])',
        message:
          "`@Scopes(…)` is on the class, but `PermissionGuard` reads `Scopes` only from the handler, so the 2 routes of `ProjectsController` run without it",
        hint: FIX("Scopes"),
      },
    ]);
    // A route with the decorator on its method is not one of them.
    const [issues] = problems;
    expect(issues === undefined ? [] : relatedOf(issues, text)).toEqual([
      {
        file: "app.ts",
        at: "list",
        message: "`GET /issues` runs without `@HasPermissions(…)`",
      },
      {
        file: "app.ts",
        at: "find",
        message: "`GET /issues/:id` runs without `@HasPermissions(…)`",
      },
    ]);
  });

  it("says what is not checked: a key it cannot read; a guard from a package is left out (changed by R132: owned guards only)", () => {
    const unknowns = shown(
      findings().filter((one) => one.kind === "unknown"),
      text,
    ).map(({ at, message, hint }) => ({ at, message, hint }));
    expect(unknowns).toEqual([
      {
        at: "@SetMetadata(`permission:${area}`, true)",
        message:
          "not checked: whether the guards of `TeamsController` read `@SetMetadata(…)`: its key is not a literal or a constant",
        hint: "give `SetMetadata` a string literal or a `const` as its key, so the guard's read can be matched to it",
      },
    ]);
  });

  it("loads a config whose facts still say what a guard `reads`, with one warning that it was removed (R132)", () => {
    const parsed = parseConfig(
      {
        plugins: [nestjs()],
        facts: {
          "@acme/nest-kit": {
            KitRolesGuard: { authenticates: true, reads: [{ key: "ROLES", from: "method" }] },
          },
        },
      },
      dir,
    );
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    expect(parsed.value.facts["@acme/nest-kit"]).toEqual({
      KitRolesGuard: { authenticates: true },
    });
    expect(parsed.value.warnings).toEqual([
      'facts["@acme/nest-kit"]["KitRolesGuard"].reads was removed and has no effect: a guard from a package is not checked, so what it reads is not needed',
    ]);
  });

  it("checks every key an authentication guard reads but its public mark, which convention/unauthenticated-route reports", () => {
    const parsed = parseConfig(
      { preset: "recommended", plugins: [nestjs()] },
      fixture("auth-roles"),
    );
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const found = check({ config: parsed.value, cwd: fixture("auth-roles") }).findings.filter(
      (one) =>
        one.kind === "problem" &&
        (one.ruleId === RULE || one.ruleId === "nestjs/convention/unauthenticated-route"),
    );
    expectMessageStandard(found);
    expect(found.map((one) => [one.ruleId, one.message])).toEqual([
      [
        RULE,
        "`@Roles(…)` is on the class, but `SessionGuard` reads `ROLES` only from the handler, so `GET /admin` runs without it",
      ],
      [
        "nestjs/convention/unauthenticated-route",
        "`@Public()` on `HealthController` is ignored: `SessionGuard` reads it with `get` on the handler only",
      ],
    ]);
  });

  describe("a decorator from a package, and guards from a package", () => {
    const pkgDir = fixture("class-decorator-package");
    const kit = path.join(pkgDir, "node_modules", "@acme", "perm-kit");

    beforeAll(() => {
      mkdirSync(kit, { recursive: true });
      writeFileSync(
        path.join(kit, "package.json"),
        '{ "name": "@acme/perm-kit", "version": "1.0.0", "types": "index.d.ts" }\n',
      );
      writeFileSync(
        path.join(kit, "index.d.ts"),
        [
          "export declare function HasPermissions(...names: string[]): ClassDecorator & MethodDecorator;",
          "export declare function Audited(): ClassDecorator;",
          "export declare class SessionGuard {",
          "  canActivate(context: unknown): boolean;",
          "}",
          "export declare class PermsGuard {",
          "  canActivate(context: unknown): boolean;",
          "}",
          "",
        ].join("\n"),
      );
    });

    afterAll(() => {
      rmSync(path.join(pkgDir, "node_modules"), { recursive: true, force: true });
    });

    function packageFindings(facts: PackageFactsConfig): readonly Finding[] {
      const parsed = parseConfig({ preset: "recommended", plugins: [nestjs()], facts }, pkgDir);
      if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
      const ours = check({ config: parsed.value, cwd: pkgDir }).findings.filter(
        (one) => one.ruleId === RULE,
      );
      expectMessageStandard(ours);
      return ours;
    }

    it("says a package decorator is not checked where a guard of the project reads a key from the handler only; guards from a package are left out (changed by R132: owned guards only)", () => {
      const ours = packageFindings({ "@acme/perm-kit": { SessionGuard: { authenticates: true } } });
      const hint =
        "to check these routes, read the class too: `reflector.getAllAndOverride(PERMISSIONS, [context.getHandler(), context.getClass()])`";
      expect(
        shown(ours, text).map(({ kind, at, message, hint }) => ({ kind, at, message, hint })),
      ).toEqual([
        {
          kind: "unknown",
          at: '@HasPermissions("issues:read")',
          message:
            "not checked: whether `HasPermissions` sets metadata a guard reads: it is a function of `@acme/perm-kit`",
          hint,
        },
        {
          kind: "unknown",
          at: '@Guarded("teams:read")',
          message:
            "not checked: whether `HasPermissions` sets metadata a guard reads: it is a function of `@acme/perm-kit`",
          hint,
        },
        {
          // A key built at run time may be any key, whichever guards run.
          kind: "unknown",
          at: '@RequirePlan("pro")',
          message:
            "not checked: whether the guards of `BillingController` read `@RequirePlan(…)`: its key is not a literal or a constant",
          hint: "a key built at run time cannot be read; `Reflector.createDecorator()` (NestJS 10.2.0 or later) gives a typed key that can: `const RequirePlan = Reflector.createDecorator<…>()`, read with `reflector.get(RequirePlan, context.getHandler())`",
        },
      ]);
    });
  });

  it("never suggests `@UseGuards` for a global guard it cannot read", () => {
    const dir = fixture("class-decorator-global");
    const parsed = parseConfig({ preset: "recommended", plugins: [nestjs()] }, dir);
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const found = check({ config: parsed.value, cwd: dir }).findings.filter(
      (one) =>
        one.kind === "unknown" &&
        (one.ruleId === RULE || one.ruleId === "nestjs/convention/unauthenticated-route"),
    );
    expectMessageStandard(found);
    expect(found.map((one) => [one.ruleId, one.hint])).toEqual([
      [RULE, "pass the guard class by name to `useGlobalGuards` or an `APP_GUARD` provider"],
      [
        "nestjs/convention/unauthenticated-route",
        "pass the guard class, or `AuthGuard(…)`, by name to `useGlobalGuards` or an `APP_GUARD` provider",
      ],
    ]);
  });
});

describe("nestjs/guard-ignores-class-decorator, guards from packages", () => {
  const unknownDir = fixture("class-decorator-unknown");
  const modules = path.join(unknownDir, "node_modules", "@acme");

  beforeAll(() => {
    const write = (name: string, lines: readonly string[]): void => {
      const folder = path.join(modules, name);
      mkdirSync(folder, { recursive: true });
      writeFileSync(
        path.join(folder, "package.json"),
        `{ "name": "@acme/${name}", "version": "1.0.0", "types": "index.d.ts" }\n`,
      );
      writeFileSync(path.join(folder, "index.d.ts"), [...lines, ""].join("\n"));
    };
    const guard = (name: string): string[] => [
      `export declare class ${name} {`,
      "  canActivate(context: unknown): boolean;",
      "}",
    ];
    write("perm-kit", [
      "export declare function HasPermissions(...names: string[]): ClassDecorator & MethodDecorator;",
      ...guard("PermsGuard"),
      ...guard("DateRangeGuard"),
      ...guard("FeatureGuard"),
      ...guard("KeyGuard"),
    ]);
    write("cache-kit", ["export declare function CacheTTL(seconds: number): ClassDecorator;"]);
  });

  afterAll(() => {
    rmSync(path.join(unknownDir, "node_modules"), { recursive: true, force: true });
  });

  function unknowns(facts: PackageFactsConfig): { at: string; message: string; hint: string }[] {
    const parsed = parseConfig({ preset: "recommended", plugins: [nestjs()], facts }, unknownDir);
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const ours = check({ config: parsed.value, cwd: unknownDir }).findings.filter(
      (one) => one.ruleId === RULE,
    );
    expectMessageStandard(ours);
    return shown(
      ours.filter((one) => one.kind === "unknown"),
      text,
    ).map(({ at, message, hint }) => ({ at, message, hint }));
  }

  it("leaves guards from a package out: only a key built at run time is not checked (changed by R132: owned guards only)", () => {
    expect(unknowns({}).map(({ message }) => message)).toEqual([
      // `SetMetadata(keyOf(type), …)` may set any key.
      "not checked: whether the guards of `ScopedController` read `@Scoped(…)`: its key is not a literal or a constant",
    ]);
  });
});

describe("nestjs/guard-ignores-class-decorator, with `Reflector.createDecorator()`", () => {
  const created = fixture("class-decorator-created");
  const kit = path.join(created, "node_modules", "@acme", "nest-kit");

  beforeAll(() => {
    mkdirSync(kit, { recursive: true });
    writeFileSync(
      path.join(kit, "package.json"),
      '{ "name": "@acme/nest-kit", "version": "1.0.0", "types": "index.d.ts" }\n',
    );
    writeFileSync(
      path.join(kit, "index.d.ts"),
      [
        'import type { ReflectableDecorator } from "@nestjs/core";',
        "export declare const KitScopes: ReflectableDecorator<string[]>;",
        "export declare class KitRolesGuard {",
        "  canActivate(context: unknown): boolean;",
        "}",
        "",
      ].join("\n"),
    );
  });

  afterAll(() => {
    rmSync(path.join(created, "node_modules"), { recursive: true, force: true });
  });

  function createdFindings(): readonly Finding[] {
    const parsed = parseConfig({ preset: "recommended", plugins: [nestjs()] }, created);
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const ours = check({ config: parsed.value, cwd: created }).findings.filter(
      (one) => one.ruleId === RULE,
    );
    expectMessageStandard(ours);
    return ours;
  }

  it("matches a read of a package's created decorator by the decorator; a guard from a package is left out (changed by R132: owned guards only)", () => {
    const problems = createdFindings().filter((one) => one.kind === "problem");
    expect(problems.map((one) => one.message)).toEqual([
      "`@KitScopes(…)` is on the class, but `PermissionGuard` reads `KitScopes` only from the handler, so `GET /scopes` runs without it",
    ]);
  });

  it("for a key built at run time, shows the decorator made with `Reflector.createDecorator()`", () => {
    const unknowns = shown(
      createdFindings().filter((one) => one.kind === "unknown"),
      text,
    ).map(({ at, message, hint }) => ({ at, message, hint }));
    expect(unknowns).toEqual([
      {
        at: '@HasPermission("teams")',
        message:
          "not checked: whether the guards of `TeamsController` read `@HasPermission(…)`: its key is not a literal or a constant",
        hint: "a key built at run time cannot be read; `Reflector.createDecorator()` (NestJS 10.2.0 or later) gives a typed key that can: `const HasPermission = Reflector.createDecorator<…>()`, read with `reflector.get(HasPermission, context.getHandler())`",
      },
      ...["ByCall", "ByLocal", "ByParameter"].map((name) => ({
        at: `@${name}(${name === "ByParameter" ? '"permission:calls"' : '"calls"'})`,
        message: `not checked: whether the guards of \`CallsController\` read \`@${name}(…)\`: its key is not a literal or a constant`,
        hint: `a key built at run time cannot be read; \`Reflector.createDecorator()\` (NestJS 10.2.0 or later) gives a typed key that can: \`const ${name} = Reflector.createDecorator<…>()\`, read with \`reflector.get(${name}, context.getHandler())\``,
      })),
    ]);
  });

  it("leaves that hint out for a NestJS without `Reflector.createDecorator`, or a `SetMetadata` call", () => {
    const mark = { written: "@HasPermission(…)", location: { file: "", start: 0, end: 0 } };
    const plain =
      "give `SetMetadata` a string literal or a `const` as its key, so the guard's read can be matched to it";
    expect(unreadKeyHint({ ...mark, decorator: "HasPermission" }, false)).toBe(plain);
    expect(unreadKeyHint({ ...mark, decorator: null }, true)).toBe(plain);
  });
});
