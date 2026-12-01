import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FileRule } from "../src/internal.js";
import { checkFixture } from "../src/testing.js";
import { meta, plugin } from "./probe-plugin.js";

let dir = "";

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "stateward-generic-base-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const NAMES: ReadonlySet<string> = new Set(["Repository", "MongoRepository"]);

/** For every variable named `probe*`: `<name>: <base><<arguments>>`, or `none`. */
const probe: FileRule = {
  kind: "file",
  meta,
  check(ctx) {
    const visit = (node: ts.Node): void => {
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text.startsWith("probe")
      ) {
        const found = ctx.types.genericBaseOf(node.name, "orm", NAMES);
        const shown =
          found === undefined
            ? "none"
            : `${found.name}<${found.typeArguments
                .map((one) => (one.kind === "class" ? `class ${one.name}` : one.text))
                .join(", ")}>`;
        ctx.report({ node, hint: "probe hint", message: `${node.name.text}: ${shown}` });
      }
      ts.forEachChild(node, visit);
    };
    visit(ctx.sourceFile);
  },
};

function probed(source: string): string[] {
  const pkg = path.join(dir, "node_modules", "orm");
  mkdirSync(pkg, { recursive: true });
  writeFileSync(
    path.join(pkg, "package.json"),
    JSON.stringify({ name: "orm", types: "index.d.ts" }),
  );
  writeFileSync(
    path.join(pkg, "index.d.ts"),
    [
      "export declare class Repository<T> { find(): Promise<T[]>; }",
      "export declare class MongoRepository<T> extends Repository<T> { aggregate(): void; }",
    ].join("\n"),
  );
  writeFileSync(path.join(dir, "a.ts"), source);
  writeFileSync(
    path.join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        target: "ES2022",
        module: "nodenext",
        moduleResolution: "nodenext",
        noEmit: true,
        types: [],
      },
      files: ["a.ts"],
    }),
  );
  return checkFixture(dir, [plugin({ probe })]).findings.map((finding) => finding.message);
}

describe("TypeQueries.genericBaseOf", () => {
  it("reads the type argument from the type, a subclass, a generic subclass and a nullable value", () => {
    expect(
      probed(
        [
          'import { MongoRepository, Repository } from "orm";',
          "export class User { id = 1; }",
          "interface Shape { id: number }",
          "class UserRepository extends Repository<User> {}",
          "class Base<T> extends Repository<T> {}",
          "class Local<T> { items: T[] = []; }",
          "declare const plain: Repository<User>;",
          "declare const sub: UserRepository;",
          "declare const generic: Base<User>;",
          "declare const mongo: MongoRepository<User>;",
          "declare const maybe: Repository<User> | undefined;",
          "declare const shape: Repository<Shape>;",
          "declare const local: Local<User>;",
          "declare const either: Repository<User> | Local<User>;",
          "export const probePlain = plain;",
          "export const probeSub = sub;",
          "export const probeGeneric = generic;",
          "export const probeMongo = mongo;",
          "export const probeMaybe = maybe;",
          "export const probeShape = shape;",
          "export const probeLocal = local;",
          "export const probeEither = either;",
        ].join("\n"),
      ),
    ).toEqual([
      "probePlain: Repository<class User>",
      "probeSub: Repository<class User>",
      "probeGeneric: Repository<class User>",
      "probeMongo: MongoRepository<class User>",
      "probeMaybe: Repository<class User>",
      "probeShape: Repository<Shape>",
      "probeLocal: none",
      "probeEither: none",
    ]);
  });

  it("reads `this`, a type parameter's constraint and the members of an intersection", () => {
    expect(
      probed(
        [
          'import { MongoRepository, Repository } from "orm";',
          "export class User { id = 1; }",
          "export class UserRepository extends MongoRepository<User> {",
          "  bump() {",
          "    const probeThis = this;",
          "    return probeThis;",
          "  }",
          "}",
          "declare const extended: Repository<User> & { byName(): void };",
          "export const probeExtended = extended;",
          "export function generic<R extends Repository<User>>(repository: R) {",
          "  const probeParameter = repository;",
          "  return probeParameter;",
          "}",
        ].join("\n"),
      ),
    ).toEqual([
      "probeThis: MongoRepository<class User>",
      "probeExtended: Repository<class User>",
      "probeParameter: Repository<class User>",
    ]);
  });

  it("does not take a class of the same name declared in the project", () => {
    expect(
      probed(
        [
          "export class User { id = 1; }",
          "class Repository<T> { items: T[] = []; }",
          "declare const own: Repository<User>;",
          "export const probeOwn = own;",
        ].join("\n"),
      ),
    ).toEqual(["probeOwn: none"]);
  });
});
