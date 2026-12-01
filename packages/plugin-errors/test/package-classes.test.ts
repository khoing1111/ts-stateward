import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChecker, parseConfig } from "@stateward/core";
import type { Checker, PackageFactsConfig } from "@stateward/core";
import { errors } from "../src/index.js";

/*
 * A package's error classes, as TypeORM ships them: each class in its own JavaScript file with a
 * declaration file beside it, required by relative path. A class's parents come from the
 * package's declarations when no facts line states them; its JavaScript is not read (0041).
 */

let project = "";

const FILES: Readonly<Record<string, string>> = {
  "package.json":
    '{ "name": "orm-lib", "version": "0.3.17", "main": "index.js", "types": "index.d.ts" }\n',
  "index.d.ts": `export { OrmError } from "./error/OrmError";
export { NotFoundError } from "./error/NotFoundError";
export { QueryError } from "./error/QueryError";
export declare class Manager {
  findOrFail(id: number): Promise<string>;
  query(sql: string): Promise<unknown>;
}
`,
  "index.js": `"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const NotFoundError_1 = require("./error/NotFoundError");
class Manager {
  async find(id) {
    return id > 0 ? "found" : null;
  }
  async findOrFail(id) {
    return this.find(id).then((value) => {
      if (value === null) return Promise.reject(new NotFoundError_1.NotFoundError(id));
      return Promise.resolve(value);
    });
  }
  async query(sql) {
    return sql;
  }
}
exports.Manager = Manager;
`,
  "error/OrmError.d.ts": "export declare class OrmError extends Error {}\n",
  "error/OrmError.js": `"use strict";
class OrmError extends Error {}
exports.OrmError = OrmError;
`,
  "error/NotFoundError.d.ts": `import { OrmError } from "./OrmError";
export declare class NotFoundError extends OrmError {
  constructor(id: number);
}
`,
  "error/NotFoundError.js": `"use strict";
const OrmError_1 = require("./OrmError");
class NotFoundError extends OrmError_1.OrmError {
  constructor(id) {
    super();
    this.message = "not found: " + id;
  }
}
exports.NotFoundError = NotFoundError;
`,
  "error/QueryError.d.ts": `import { OrmError } from "./OrmError";
export declare class QueryError extends OrmError {}
`,
  "error/QueryError.js": `"use strict";
const OrmError_1 = require("./OrmError");
class QueryError extends OrmError_1.OrmError {}
exports.QueryError = QueryError;
`,
};

const APP = `import { Manager, NotFoundError, OrmError } from "orm-lib";

export async function loadAny(manager: Manager): Promise<string> {
  return manager.findOrFail(1);
}

export async function loadOrNull(manager: Manager): Promise<string | null> {
  try {
    return await manager.findOrFail(1);
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}

export async function runAny(manager: Manager): Promise<unknown> {
  return manager.query("select 1");
}

export async function runOrNull(manager: Manager): Promise<unknown> {
  try {
    return await manager.query("select 1");
  } catch (error) {
    if (error instanceof OrmError) return null;
    throw error;
  }
}
`;

beforeAll(() => {
  project = mkdtempSync(path.join(tmpdir(), "stateward-package-classes-"));
  const root = path.join(project, "node_modules", "orm-lib");
  for (const [name, text] of Object.entries(FILES)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), text);
  }
  mkdirSync(path.join(project, "src"));
  writeFileSync(path.join(project, "src", "app.ts"), APP);
  writeFileSync(
    path.join(project, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: { strict: true, module: "ESNext", moduleResolution: "Bundler", types: [] },
      include: ["src"],
    }),
  );
});

afterAll(() => {
  rmSync(project, { recursive: true, force: true });
});

function checker(facts: PackageFactsConfig): Checker {
  const parsed = parseConfig({ preset: "recommended", plugins: [errors()], facts }, project);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  const made = createChecker({ config: parsed.value, cwd: project });
  made.check();
  return made;
}

function hoverOn(target: Checker, name: string): string {
  const file = path.join(project, "src", "app.ts");
  const at = readFileSync(file, "utf8").indexOf(`function ${name}`) + "function ".length;
  return target.hover(file, at).join("\n\n");
}

describe("a package's error classes", () => {
  it("reads the parents of a class a facts line names from the package's declarations", () => {
    const target = checker({ "orm-lib": { "Manager.query": { rejects: ["QueryError"] } } });
    expect(hoverOn(target, "runAny")).toBe("rejects: QueryError (orm-lib 0.3.17: config)");
    // `QueryError extends OrmError`, as its declaration says: the `instanceof` test handles it.
    expect(hoverOn(target, "runOrNull")).toBe("throws nothing known");
  });
});
