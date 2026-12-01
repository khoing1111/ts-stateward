import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { main } from "stateward";
import { nestVersionOf } from "../src/nest.js";
import { fixture } from "./helpers.js";

async function run(
  argv: readonly string[],
  cwd = fixture("routes"),
): Promise<{ code: number; stdout: string; stderr: string }> {
  let stdout = "";
  let stderr = "";
  const code = await main(argv, {
    cwd,
    stdout: (text) => (stdout += text),
    stderr: (text) => (stderr += text),
    color: false,
  });
  return { code, stdout, stderr };
}

describe("stateward routes", () => {
  it("prints every route with its pipes and what each parameter receives", async () => {
    const { code, stdout, stderr } = await run(["routes", "--no-cache"]);
    expect({ code, stderr }).toEqual({ code: 0, stderr: "" });
    expect(stdout).toBe(
      [
        "app: main.ts:10, Nest 12",
        "",
        "GET /api/items/:id  ItemsController.find  items.controller.ts:15",
        "  guards: none",
        "  pipes: ValidationPipe (global: transform, whitelist)",
        "  parameters:",
        '    id  @Param("id")  number  receives number for a number string; not checked otherwise  not checked',
        "",
        "GET /api/items  ItemsController.list  items.controller.ts:20",
        "  guards: none",
        "  pipes: ValidationPipe (global: transform, whitelist)",
        "  parameters:",
        '    page  @Query("page", ParseIntPipe)  number   receives number, from ParseIntPipe',
        '    flag  @Query("flag")                boolean  receives not checked                not checked',
        "",
        "POST /api/items  ItemsController.create  items.controller.ts:25",
        "  guards: none",
        "  pipes: ValidationPipe (global: transform, whitelist)",
        "  parameters:",
        "    body  @Body()  CreateItemDto  receives validated by ValidationPipe",
        "      name    string            accepts string",
        '      status  "draft" | "paid"  accepts string  nestjs/validator-type-mismatch',
        "",
        "3 routes, 0 parameters reported by nestjs/input-type-mismatch, 1 DTO property reported by the validator rules, 2 places not checked (`stateward check --verbose` lists them).",
        "",
      ].join("\n"),
    );
  });

  it("gives the same as rows with --format json", async () => {
    const { code, stdout } = await run(["routes", "--format", "json", "--no-cache"]);
    expect(code).toBe(0);
    const rows: unknown = JSON.parse(stdout);
    expect(rows).toHaveLength(3);
    expect(rows).toMatchObject([
      {
        method: "GET",
        path: "/api/items/:id",
        controller: "ItemsController",
        handler: "find",
        file: "items.controller.ts",
        line: 15,
        guards: "none",
        pipes: ["ValidationPipe (global: transform, whitelist)"],
        multipart: false,
        nestMajor: 12,
        params: [
          {
            name: "id",
            decorator: '@Param("id")',
            declared: "number",
            metadata: "Number",
            receives: "number for a number string; not checked otherwise",
            findings: [],
            notChecked: [
              "not checked: what `transform` gives `id` for a value that is not a number: the NestJS docs do not say",
            ],
          },
        ],
      },
      { method: "GET", path: "/api/items" },
      {
        method: "POST",
        path: "/api/items",
        params: [
          {
            receives: "validated by ValidationPipe",
            properties: [
              { name: "name", declared: "string", accepts: "string", rules: [] },
              {
                name: "status",
                declared: '"draft" | "paid"',
                accepts: "string",
                rules: ["nestjs/validator-type-mismatch"],
              },
            ],
          },
        ],
      },
    ]);
  });

  it("reads the Nest version the project declares", async () => {
    const { code, stdout } = await run(["routes", "--no-cache"], fixture("v10"));
    expect(code).toBe(0);
    expect(stdout).toContain("app: main.ts:9, Nest 10\n");
  });

  it("prints each route's guards, where each is applied, and its public mark", async () => {
    const { code, stdout } = await run(["routes", "--no-cache"], fixture("guards-correct"));
    expect(code).toBe(0);
    const guards = stdout.split("\n").filter((line) => line.startsWith("  guards: "));
    expect(guards).toEqual([
      "  guards: JwtAuthGuard (global, authenticates)",
      "  guards: JwtAuthGuard (global, authenticates)",
      "  guards: JwtAuthGuard (global, authenticates); public: @Public()",
      "  guards: JwtAuthGuard (global, authenticates); public: @Open(true)",
      "  guards: JwtAuthGuard (global, authenticates); public: @Public()",
      '  guards: JwtAuthGuard (global, authenticates), AuthGuard("jwt") (controller)',
      "  guards: JwtAuthGuard (global, authenticates), ApiKeyGuard (method, authenticates); public: @Public()",
    ]);
  });

  it("is listed in --help, and has its own help", async () => {
    const overview = await run(["--help"]);
    expect(overview.stdout).toContain("commands from your packs:");
    expect(overview.stdout).toContain("  routes ");
    const own = await run(["routes", "--help"]);
    expect(own.stdout).toContain("usage: stateward routes [--format pretty|json]");
  });
});

describe("the Nest version", () => {
  it("is not known, never the latest major, when nothing installed or declared says", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "stateward-nest-version-"));
    try {
      writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "no-nest" }));
      expect(nestVersionOf(path.join(dir, "main.ts"))).toEqual({
        kind: "unread",
        reason: "the @nestjs/common version is not known",
        hint: "install `@nestjs/common`, or declare its version in package.json",
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("is the one major of the declared range, and not known when the range spans majors", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "stateward-nest-range-"));
    try {
      const declare = (range: string): void => {
        writeFileSync(
          path.join(dir, "package.json"),
          JSON.stringify({ name: "ranged", dependencies: { "@nestjs/common": range } }),
        );
      };
      declare("^10.4.22");
      expect(nestVersionOf(path.join(dir, "main.ts"))).toEqual({
        kind: "known",
        major: 10,
        from: "declared",
      });
      declare(">=9");
      expect(nestVersionOf(path.join(dir, "main.ts"))).toEqual({
        kind: "unread",
        reason: "package.json allows `@nestjs/common@>=9`, which spans majors",
        hint: "install `@nestjs/common`, so the version it runs is known",
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("is the installed major", () => {
    expect(nestVersionOf(path.join(fixture("routes"), "main.ts"))).toMatchObject({
      kind: "known",
      major: 12,
    });
  });
});
