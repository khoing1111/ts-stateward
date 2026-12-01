import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { check, parseConfig } from "../src/index.js";
import type { FileRule } from "../src/index.js";
import { meta, plugin } from "./probe-plugin.js";

/*
 * The platform is one list in core: TypeScript's lib, Node's types, and the packages the config's
 * `platform` adds (Bun, Deno, Workers). What they declare is the platform's own.
 */

class PlatformTestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlatformTestError";
  }
}

/** Reports `<name>: <platform or not>` for every call of a name. */
const platformProbe: FileRule = {
  kind: "file",
  meta,
  check(ctx) {
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        ctx.report({
          node,
          hint: "probe hint",
          message: `${node.expression.text}: ${String(ctx.types.isPlatformName(node.expression))}`,
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(ctx.sourceFile);
  },
};

let dir = "";

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "stateward-platform-"));
  const write = (relative: string, text: string): void => {
    const file = path.join(dir, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  write(
    "tsconfig.json",
    JSON.stringify({
      compilerOptions: { strict: true, noEmit: true, types: ["edge-runtime"] },
      include: ["*.ts"],
    }),
  );
  write(
    "node_modules/@types/edge-runtime/package.json",
    JSON.stringify({ name: "@types/edge-runtime", version: "1.0.0", types: "index.d.ts" }),
  );
  write(
    "node_modules/@types/edge-runtime/index.d.ts",
    "declare function waitUntil(ms: number): void;\n",
  );
  write("a.ts", "waitUntil(1);\nconst own = (): void => {};\nown();\nString(1);\n");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function messages(extra: Record<string, unknown>): string[] {
  const parsed = parseConfig(
    {
      plugins: [plugin({ platform: platformProbe })],
      rules: { "probe/platform": "warning" },
      ...extra,
    },
    dir,
  );
  if (!parsed.ok) throw new PlatformTestError(parsed.errors.join("\n"));
  return check({ config: parsed.value, cwd: dir }).findings.map((finding) => finding.message);
}

describe("the platform", () => {
  it("is TypeScript's lib and Node's types by default, not another package", () => {
    expect(messages({})).toEqual(["waitUntil: false", "own: false", "String: true"]);
  });

  it("takes the packages the config's `platform` adds", () => {
    expect(messages({ platform: ["@types/edge-runtime"] })).toEqual([
      "waitUntil: true",
      "own: false",
      "String: true",
    ]);
  });

  it("must be a list of package names", () => {
    const parsed = parseConfig({ plugins: [], platform: "bun-types" }, dir);
    expect(parsed.ok ? [] : parsed.errors).toEqual(["platform must be an array of strings"]);
  });
});
