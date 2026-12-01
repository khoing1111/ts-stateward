import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { check, loadAllRules, parseConfig } from "@stateward/core/internal";
import type { PackageFactsConfig } from "@stateward/core";
import { expectMessageStandard } from "@stateward/core/testing";
import { errors } from "@stateward/plugin-errors";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { nestjs } from "../src/index.js";
import { fixture, shown } from "./helpers.js";

// A filter class the package exports only from a module of its own (`lib/catch/…`), which the
// project imports by that path; and packages whose other entry points are `exports` subpaths or
// `typesVersions` paths. A key is a name as written from its module (0041): the type checker
// resolves it, so a name only another module exports is not one of the package root's.

const RULE = "nestjs/error-becomes-500";
const dir = fixture("package-facts-deep");
const modules = path.join(dir, "node_modules", "@acme");
const text = (file: string): string => readFileSync(file, "utf8");

function write(name: string, manifest: Record<string, unknown>, files: Record<string, string[]>) {
  const folder = path.join(modules, name);
  for (const [file, lines] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    writeFileSync(path.join(folder, file), [...lines, ""].join("\n"));
  }
  writeFileSync(
    path.join(folder, "package.json"),
    `${JSON.stringify({ name: `@acme/${name}`, version: "1.0.0", ...manifest })}\n`,
  );
}

beforeAll(async () => {
  await loadAllRules([errors()]);
  write(
    "nest-kit",
    { types: "index.d.ts" },
    {
      "index.d.ts": [
        "export declare class JwtGuard {",
        "  canActivate(context: unknown): boolean;",
        "}",
        "export declare class PaymentError extends Error {}",
      ],
      "lib/catch/axios-error.catch.d.ts": [
        "export declare class AxiosErrorExceptionFilter {",
        "  catch(error: unknown, host: unknown): void;",
        "}",
      ],
      "lib/other.d.ts": ["export declare function other(): void;"],
    },
  );
  write(
    "modern",
    { exports: { ".": { types: "./index.d.ts" }, "./errors": { types: "./errors.d.ts" } } },
    {
      "index.d.ts": ["export declare function connect(): void;"],
      "errors.d.ts": ["export declare class ModernError extends Error {}"],
    },
  );
  write(
    "old",
    { types: "index.d.ts", typesVersions: { "*": { extra: ["extra.d.ts"] } } },
    {
      "index.d.ts": ["export declare function start(): void;"],
      "extra.d.ts": ["export declare function extra(): void;"],
    },
  );
});

afterAll(() => {
  rmSync(path.join(dir, "node_modules"), { recursive: true, force: true });
});

function run(facts: PackageFactsConfig) {
  const parsed = parseConfig(
    {
      preset: "recommended",
      plugins: [errors(), nestjs()],
      addons: [RULE],
      facts: { "@acme/nest-kit": { JwtGuard: { authenticates: true } }, ...facts },
    },
    dir,
  );
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  const result = check({ config: parsed.value, cwd: dir });
  const ours = result.findings.filter((one) => one.ruleId === RULE);
  expectMessageStandard(ours);
  return {
    filter: shown(ours, text).map(({ kind, at, message }) => `${kind} ${at} ${message}`),
    warnings: result.notes?.unmatchedFacts ?? [],
    notChecked: result.notes?.factsNotChecked ?? [],
  };
}

const UNREAD_FILTER = [
  "unknown charge not checked: whether `GET /payments/charge` answers 500: the filter `AxiosErrorExceptionFilter` comes from `@acme/nest-kit`, whose `@Catch` is not read",
];

describe("facts for a declaration in a module of its package", () => {
  it("does not find under the package root a name only another module exports, and warns", () => {
    const found = run({
      "@acme/nest-kit": {
        JwtGuard: { authenticates: true },
        AxiosErrorExceptionFilter: { catches: ["*"] },
        Nothing: { throws: [] },
      },
    });
    expect(found.filter).toEqual(UNREAD_FILTER);
    expect(found.warnings).toEqual([
      "`@acme/nest-kit` has no function `AxiosErrorExceptionFilter`",
      "`@acme/nest-kit` has no function `Nothing`",
    ]);
  });

  it("says a key is not checked when the project's types do not load its module", () => {
    const found = run({
      "@acme/modern/errors": { ModernError: { extends: "Error" } },
      "@acme/old/extra": { extra: { throws: [] } },
    });
    expect(found.filter).toEqual(UNREAD_FILTER);
    expect(found.warnings).toEqual([]);
    expect(found.notChecked).toEqual([
      "not checked: whether `@acme/modern/errors` declares `ModernError`: the project's types do not load `@acme/modern/errors`",
      "not checked: whether `@acme/old/extra` declares `extra`: the project's types do not load `@acme/old/extra`",
    ]);
  });

  it("applies a key that is a module path of the package to the declarations of that module", () => {
    const found = run({
      "@acme/nest-kit/lib/catch/axios-error.catch": {
        AxiosErrorExceptionFilter: { catches: ["*"] },
      },
    });
    expect(found).toEqual({ filter: [], warnings: [], notChecked: [] });
  });

  it("does not apply it to a declaration of another module", () => {
    const found = run({
      "@acme/nest-kit/lib/other": { AxiosErrorExceptionFilter: { catches: ["*"] } },
    });
    expect(found.filter).toEqual(UNREAD_FILTER);
    expect(found.notChecked).toEqual([
      "not checked: whether `@acme/nest-kit/lib/other` declares `AxiosErrorExceptionFilter`: the project's types do not load `@acme/nest-kit/lib/other`",
    ]);
  });

  it("says a module path that resolves to nothing is not checked, and applies nothing", () => {
    const found = run({
      "@acme/nest-kit/lib/none": { AxiosErrorExceptionFilter: { catches: ["*"] } },
    });
    expect(found.filter).toEqual(UNREAD_FILTER);
    expect(found.notChecked).toEqual([
      "not checked: whether `@acme/nest-kit/lib/none` declares `AxiosErrorExceptionFilter`: the project's types do not load `@acme/nest-kit/lib/none`",
    ]);
  });
});
