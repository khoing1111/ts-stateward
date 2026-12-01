import { defineRule } from "@stateward/core";
import type { FileModel } from "./model.js";
import { projectOf, reportAll } from "./project.js";
import { readFile } from "./read.js";
import { shutdownFindings } from "./shutdown.js";

const EXPLAIN = `# nestjs/shutdown-hooks-not-enabled

A NestJS app whose providers or modules have \`onModuleDestroy\`, \`beforeApplicationShutdown\` or \`onApplicationShutdown\`, and that does not call \`enableShutdownHooks()\`: on SIGTERM those hooks never run.

\`\`\`ts example-bad
import { Injectable, Module, OnModuleDestroy } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

@Injectable()
export class QueueConsumer implements OnModuleDestroy {
  async onModuleDestroy() {
    console.log("draining the queue before exit");
  }
}

@Module({ providers: [QueueConsumer] })
class AppModule {}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
void bootstrap();
\`\`\`

Call \`enableShutdownHooks()\` once the app is created:

\`\`\`ts example-good
import { Injectable, Module, OnModuleDestroy } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

@Injectable()
export class QueueConsumer implements OnModuleDestroy {
  async onModuleDestroy() {
    console.log("draining the queue before exit");
  }
}

@Module({ providers: [QueueConsumer] })
class AppModule {}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  await app.listen(3000);
}
void bootstrap();
\`\`\`

There is no quick fix: the call belongs where you set up the app.

## Why it matters

Nest calls \`onModuleDestroy\`, \`beforeApplicationShutdown\` and \`onApplicationShutdown\` when the app is closed. A container platform stops a process with SIGTERM, and Nest listens for it only after \`enableShutdownHooks()\`: without it the process ends at once, connections are not closed, and work in progress (a queue message, a batch) is dropped. Nothing reports it; the hooks never run in production. The NestJS docs state it (Lifecycle events, Application shutdown: "To use shutdown hooks, you must enable listeners by calling \`enableShutdownHooks()\`") from the NestJS 7 docs on; with another or an unknown NestJS version, the app is "not checked".

It reads every \`NestFactory.create\`, \`createMicroservice\` and \`createApplicationContext\` call, and the calls on the app in the same function and one project function deep (\`setupApp(app)\`). An \`app.close()\` the code calls itself, for instance in its own signal handler, runs the hooks too, so it counts.

The finding lists every class with a shutdown hook in the project: the rule does not read which module of which app a class belongs to.

The pack is experimental: its findings have not yet been measured on enough real projects.

## When it says “not checked”

- \`enableShutdownHooks()\` is called under a condition;
- the app is passed to a function stateward does not read, or the function that creates it returns it;
- the result of \`NestFactory.create\` is not held in a variable;
- one app of the project enables the hooks and another does not: which classes the second one runs is not read.

## What it does not catch

- hooks of classes from packages;
- an app made in a test (\`Test.createTestingModule\`).

## Turn it on or off

\`\`\`ts
rules: { "nestjs/shutdown-hooks-not-enabled": "off" } // or "warning"
\`\`\`
`;

export const shutdownHooksNotEnabled = defineRule<FileModel>({
  kind: "project",
  meta: {
    description:
      "A NestJS app whose providers or modules have `onModuleDestroy`, `beforeApplicationShutdown` or `onApplicationShutdown`, and that does not call `enableShutdownHooks()`: on SIGTERM those hooks never run.",
    summary: "an app with shutdown hooks that does not call `enableShutdownHooks()`",
    defaultSeverity: "error",
    tier: "core",
    group: "providers",
    explain: EXPLAIN,
  },
  summarize: (ctx) => readFile(ctx),
  check(summaries, ctx) {
    reportAll(ctx, shutdownFindings(projectOf(summaries).files));
  },
});
