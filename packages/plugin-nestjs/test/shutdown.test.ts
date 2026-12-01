import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { check, relatedOf, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

const RULE = ["nestjs/shutdown-hooks-not-enabled"];
const text = (file: string): string => readFileSync(file, "utf8");

function findings(name: string): Shown[] {
  return shown(check(name, RULE), text);
}

describe("nestjs/shutdown-hooks-not-enabled: reported", () => {
  it("reports an app that does not enable the hooks, at `NestFactory.create`, listing the classes", () => {
    const found = check("shutdown-flagged", RULE);
    expect(shown(found, text)).toEqual([
      {
        kind: "problem",
        file: "main.ts",
        at: "NestFactory.create(AppModule)",
        message:
          "`onModuleDestroy` in 3 classes never runs on SIGTERM: the app does not call `enableShutdownHooks()`",
        hint: "call `app.enableShutdownHooks()` after `NestFactory.create`",
      },
    ]);
    const [first] = found;
    expect(first === undefined ? [] : relatedOf(first, text)).toEqual([
      {
        file: "providers.ts",
        at: "onModuleDestroy",
        message: "`Pool.onModuleDestroy` runs only when the app shuts down",
      },
      {
        file: "providers.ts",
        at: "onModuleDestroy",
        message: "`QueueConsumer.onModuleDestroy` runs only when the app shuts down",
      },
      {
        file: "providers.ts",
        at: "onModuleDestroy",
        message: "`AppModule.onModuleDestroy` runs only when the app shuts down",
      },
    ]);
  });

  it("reports an application context, naming its variable and every hook it has", () => {
    expect(findings("shutdown-worker")).toEqual([
      {
        kind: "problem",
        file: "worker.ts",
        at: "NestFactory.createApplicationContext(WorkerModule)",
        message:
          "`beforeApplicationShutdown` and `onApplicationShutdown` in `Consumer` never run on SIGTERM: the app does not call `enableShutdownHooks()`",
        hint: "call `context.enableShutdownHooks()` after `NestFactory.createApplicationContext`",
      },
    ]);
  });
});

describe("nestjs/shutdown-hooks-not-enabled: not reported", () => {
  it("accepts `enableShutdownHooks()` one function deep, and `close()` in the app's own signal handler", () => {
    expect(findings("shutdown-correct")).toEqual([]);
  });
});

describe("nestjs/shutdown-hooks-not-enabled: not checked", () => {
  it("says what it cannot read: a condition, an unread function, a returned app, an app in no variable", () => {
    expect(findings("shutdown-unread")).toEqual([
      {
        kind: "unknown",
        file: "chained.ts",
        at: "NestFactory.create(AppModule)",
        message:
          "not checked: whether the app calls `enableShutdownHooks()`: the result of `NestFactory.create` is not held in a variable",
        hint: "hold the app in a variable, `const app = await NestFactory.create(…)`, and call `app.enableShutdownHooks()`",
      },
      {
        kind: "unknown",
        file: "conditional.ts",
        at: "app.enableShutdownHooks()",
        message:
          "not checked: whether `enableShutdownHooks()` runs: it is called under a condition",
        hint: "call `enableShutdownHooks()` in every case, in the function that creates the app",
      },
      {
        kind: "unknown",
        file: "configured.ts",
        at: "configure(app)",
        message:
          "not checked: whether the app calls `enableShutdownHooks()`: the app is passed to `configure`, which stateward does not read",
        hint: "call `app.enableShutdownHooks()` in the function that creates the app",
      },
      {
        kind: "unknown",
        file: "factory.ts",
        at: "return app;",
        message:
          "not checked: whether the app calls `enableShutdownHooks()`: the function that creates the app returns it",
        hint: "call `app.enableShutdownHooks()` in the function that creates the app",
      },
    ]);
  });

  it("does not guess which classes an app runs when another app enables the hooks", () => {
    expect(findings("shutdown-mixed")).toEqual([
      {
        kind: "unknown",
        file: "worker.ts",
        at: "NestFactory.createApplicationContext(WorkerModule)",
        message:
          "not checked: which classes with shutdown hooks the app runs: another app enables them",
        hint: "call `worker.enableShutdownHooks()` in this app too if its modules have shutdown hooks",
      },
    ]);
  });
});
