import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { main } from "stateward";
import { check, fixture, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

const RULE = ["nestjs/convention/unauthenticated-route"];

function findings(name: string): Shown[] {
  return shown(check(name, RULE), (file) => readFileSync(file, "utf8"));
}

async function routes(name: string): Promise<string> {
  let stdout = "";
  const code = await main(["routes", "--no-cache"], {
    cwd: fixture(name),
    stdout: (text) => (stdout += text),
    stderr: () => undefined,
    color: false,
  });
  expect(code).toBe(0);
  return stdout;
}

describe("nestjs/convention/unauthenticated-route: an `APP_GUARD` provider guards its own apps", () => {
  it("reports the routes of an app whose module graph does not hold the provider's module", () => {
    expect(findings("guards-app-guard-apps")).toEqual([
      {
        kind: "problem",
        file: "controllers.ts",
        at: "read",
        message: "`GET /metrics` has no guard stated as authenticating and is not marked public",
        hint: "add `@UseGuards(SessionGuard)`",
      },
    ]);
  });

  it("counts no guard for a module that no app imports", () => {
    expect(findings("guards-app-guard-orphan")).toEqual([
      {
        kind: "problem",
        file: "main.ts",
        at: "list",
        message: "`GET /users` has no guard stated as authenticating and is not marked public",
        hint: "add `@UseGuards(SessionGuard)`",
      },
    ]);
  });

  it("reads a provider in a `const` list the root module uses once: it guards every route the app serves", () => {
    expect(findings("guards-app-guard-const")).toEqual([]);
  });

  it("is not checked when that list is used more than once", () => {
    expect(findings("guards-app-guard-const-twice")).toEqual([
      {
        kind: "unknown",
        file: "main.ts",
        at: "SessionGuard",
        message:
          "not checked: which routes the `APP_GUARD` provider `SessionGuard` guards: the provider is not written in a `@Module` decorator",
        hint: "list the provider in the `providers` of its module's `@Module`",
      },
    ]);
  });

  it("is not checked when the imports that would load the provider's module are not read", () => {
    expect(findings("guards-app-guard-unread")).toEqual([
      {
        kind: "unknown",
        file: "auth.ts",
        at: "SessionGuard",
        message:
          "not checked: which routes the `APP_GUARD` provider `SessionGuard` guards: the `imports` of `AppModule` are not read",
        hint: "list the imported modules by name in `imports`",
      },
    ]);
  });

  it("shows the guard in `stateward routes` on its own app's routes only", async () => {
    const out = await routes("guards-app-guard-apps");
    expect(out).toContain("GET /users  UsersController.list");
    const [users, metrics] = ["GET /users ", "GET /metrics "].map((head) => {
      const start = out.indexOf(head);
      return out.slice(start, out.indexOf("\n\n", start));
    });
    expect(users).toContain("guards: SessionGuard (global, authenticates)");
    expect(metrics).toContain("guards: none");
  });
});
