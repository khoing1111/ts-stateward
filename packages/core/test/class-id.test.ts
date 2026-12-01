import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { check, classIdOf, packageNameOf, parseConfig } from "../src/index.js";
import type { FileRule, TypeQueries } from "../src/index.js";
import { meta, plugin } from "./probe-plugin.js";

/* A class's id is the language's: the project's symbol id, `builtin:` or `package:`. */

class ClassIdTestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClassIdTestError";
  }
}

/** Reports the id of the class each `new X()` makes. */
const idProbe: FileRule = {
  kind: "file",
  meta,
  check(ctx) {
    const visit = (node: ts.Node): void => {
      if (ts.isNewExpression(node)) {
        ctx.report({
          node,
          hint: "probe hint",
          message: `${node.expression.getText()}: ${classIdOf(ctx.types, node.expression) ?? "none"}`,
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(ctx.sourceFile);
  },
};

let dir = "";

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "stateward-class-id-"));
  const write = (relative: string, text: string): void => {
    const file = path.join(dir, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  write(
    "tsconfig.json",
    JSON.stringify({
      compilerOptions: { strict: true, noEmit: true, module: "NodeNext", types: [] },
      include: ["*.ts"],
    }),
  );
  write("package.json", JSON.stringify({ name: "app", type: "module" }));
  write(
    "node_modules/orm/package.json",
    JSON.stringify({ name: "orm", version: "1.0.0", types: "index.d.ts" }),
  );
  write("node_modules/orm/index.d.ts", "export declare class QueryFailedError extends Error {}\n");
  write(
    "a.ts",
    [
      'import * as orm from "orm";',
      "class NotFound extends Error {}",
      "new NotFound();",
      "new TypeError();",
      "new orm.QueryFailedError();",
      "",
    ].join("\n"),
  );
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("classIdOf", () => {
  it("names a class of the project, of the platform and of a package", () => {
    const parsed = parseConfig(
      { plugins: [plugin({ ids: idProbe })], rules: { "probe/ids": "warning" } },
      dir,
    );
    if (!parsed.ok) throw new ClassIdTestError(parsed.errors.join("\n"));
    const messages = check({ config: parsed.value, cwd: dir }).findings.map((one) => one.message);
    expect(messages[0]).toMatch(/^NotFound: .+NotFound/);
    expect(messages.slice(1)).toEqual([
      "TypeError: builtin:TypeError",
      "orm.QueryFailedError: package:orm#QueryFailedError",
    ]);
  });
});

describe("packageNameOf", () => {
  // Only `packageOf` is read, for a file outside node_modules.
  const none: Pick<TypeQueries, "packageOf"> = { packageOf: () => undefined };
  const named = (file: string): string | undefined => packageNameOf(none, file);

  it("reads the package of a path in node_modules, with either slash", () => {
    expect(named("/r/node_modules/.pnpm/axios@1.6.0/node_modules/axios/index.d.ts")).toBe("axios");
    expect(named("/r/node_modules/@types/babel__core/index.d.ts")).toBe("@babel/core");
    expect(named("C:\\r\\node_modules\\@nestjs\\common\\index.d.ts")).toBe("@nestjs/common");
  });

  it("is undefined, never a guess, outside node_modules when no package.json names it", () => {
    expect(named("/srv/typings/legacy-sdk/index.d.ts")).toBeUndefined();
    expect(named("D:/typings/legacy-sdk/index.d.ts")).toBeUndefined();
  });
});
