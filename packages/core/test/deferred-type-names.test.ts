import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBackend } from "../src/backend/typescript6.js";
import { parseConfig } from "../src/internal.js";
import { checkFactKeys, unmatchedFacts } from "../src/package-facts.js";

/*
 * The names below a library export (`factTarget`) come from the properties of its type. A type
 * that TypeScript has not resolved (a conditional or indexed-access type over a generic) has no
 * properties of its own: TypeScript derives them from the constraint, which on a model library's
 * types (outline's Sequelize models: `check` of one file ran out of 8 GB in
 * `getPropertiesOfType`) took minutes and gigabytes. Such a type lists no names, and a `facts` key
 * below it is "not checked", not a name the module lacks.
 */
describe("the names below an export whose type is deferred", () => {
  let dir = "";
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), "stateward-deferred-"));
    mkdirSync(path.join(dir, "node_modules", "pkg"), { recursive: true });
    writeFileSync(
      path.join(dir, "node_modules", "pkg", "package.json"),
      JSON.stringify({ name: "pkg", version: "1.0.0", types: "index.d.ts" }),
    );
    writeFileSync(
      path.join(dir, "node_modules", "pkg", "index.d.ts"),
      [
        "export declare const plain: { shared: number };",
        "export type Deferred<T> = T extends string ? { shared: number } : { shared: string };",
        "export type Picked<T, K extends keyof T> = T[K];",
        "export type Both<T> = { shared: number } & (T extends string ? { a: 1 } : { b: 2 });",
        "export declare class Model<A extends {}> {",
        "  static attributes: A;",
        "}",
        "export type Attributes<M extends Model<any>> = M extends Model<infer A> ? A : never;",
        "export declare class User extends Model<{ id: number }> {",
        "  name: string;",
        "}",
        "export declare class Holder<T> {",
        "  value: T extends string ? { shared: number } : { shared: string };",
        "}",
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
    writeFileSync(
      path.join(dir, "a.ts"),
      'import { plain } from "pkg";\nexport const a = plain;\n',
    );
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const targetOf = (name: string) => {
    const parsed = parseConfig({ preset: "recommended", plugins: [] }, dir);
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const [unit] = createBackend({ config: parsed.value, cwd: dir }).open(new Map());
    if (unit === undefined) throw new Error("the fixture has one project");
    return { unit, target: unit.types.factTarget("pkg", name) };
  };
  const kindOf = (name: string): string => targetOf(name).target.kind;

  it("lists the properties of a resolved type, a model class and its own members", () => {
    expect(kindOf("plain.shared")).toBe("found");
    expect(kindOf("User.name")).toBe("found");
    expect(kindOf("Model.*")).toBe("found");
  });

  it("lists none below a deferred conditional alias, a member of one, or an indexed access", () => {
    for (const name of ["Deferred.shared", "Holder.value.shared", "Picked.shared", "Both.shared"]) {
      expect(kindOf(name)).toBe("deferred");
    }
    expect(targetOf("Holder.value.shared").target).toEqual({
      kind: "deferred",
      at: "Holder.value",
    });
    expect(targetOf("Attributes.id").target).toEqual({ kind: "deferred", at: "Attributes" });
  });

  it("says a key below a deferred type is not checked, and never that the module lacks it", () => {
    const facts = {
      pkg: {
        "Deferred.shared": { throws: ["Error"] },
        "Holder.value.*": { throws: ["Error"] },
        "plain.nothing": { throws: ["Error"] },
      },
    };
    const { unit } = targetOf("plain.shared");
    const checks = checkFactKeys(facts, unit.types);
    expect(checks.map((one) => one.kind)).toEqual(["deferred", "deferred", "no-name"]);
    const { unmatched, notChecked } = unmatchedFacts([checks], facts);
    expect(notChecked).toEqual([
      "not checked: whether `pkg` declares `Deferred.shared`: the type of `Deferred` is deferred (a conditional or indexed-access type), so its members cannot be listed",
      "not checked: whether `pkg` declares `Holder.value.*`: the type of `Holder.value` is deferred (a conditional or indexed-access type), so its members cannot be listed",
    ]);
    expect(unmatched).toEqual(["`pkg` has no function `plain.nothing`"]);
  });
});
