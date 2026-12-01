import { defineRule } from "@stateward/core";
import type { FileModel } from "./model.js";
import { projectOf, reportAll } from "./project.js";
import { readFile } from "./read.js";
import { scopeFindings } from "./scope.js";

const EXPLAIN = `# nestjs/singleton-becomes-request-scoped

A NestJS provider that must be a singleton (a Passport strategy, a class with \`@Cron\`, a gateway before NestJS 12, a class with lifecycle hooks, or one declared \`Scope.DEFAULT\`) that a request-scoped dependency makes request-scoped.

\`\`\`ts example-bad
import { Inject, Injectable, Module, OnModuleInit } from "@nestjs/common";
import { REQUEST } from "@nestjs/core";

@Injectable()
export class TenantContext {
  constructor(@Inject(REQUEST) readonly request: unknown) {}
}

@Injectable()
export class UsersService {
  constructor(readonly tenant: TenantContext) {}
}

@Injectable()
export class CacheWarmer implements OnModuleInit {
  constructor(readonly users: UsersService) {}

  onModuleInit() {
    console.log("warming", this.users);
  }
}

@Module({ providers: [TenantContext, UsersService, CacheWarmer] })
export class AppModule {}
\`\`\`

Keep the per-request data in \`AsyncLocalStorage\`, so every provider stays a singleton:

\`\`\`ts example-good
import { Injectable, Module, OnModuleInit } from "@nestjs/common";

/** An \`AsyncLocalStorage\` a middleware fills for each request: \`tenants.run({ tenantId }, next)\`. */
declare const tenants: { getStore(): { tenantId: string } | undefined };

@Injectable()
export class TenantContext {
  get tenantId(): string | undefined {
    return tenants.getStore()?.tenantId;
  }
}

@Injectable()
export class UsersService {
  constructor(readonly tenant: TenantContext) {}
}

@Injectable()
export class CacheWarmer implements OnModuleInit {
  constructor(readonly users: UsersService) {}

  onModuleInit() {
    console.log("warming", this.users);
  }
}

@Module({ providers: [TenantContext, UsersService, CacheWarmer] })
export class AppModule {}
\`\`\`

There is no quick fix: the choice between \`AsyncLocalStorage\` and breaking the chain depends on where the per-request data is kept.

## Why it matters

In Nest, a provider that depends on a request-scoped one becomes request-scoped too: Nest builds it for each request, and never at startup. The NestJS docs state what that breaks: lifecycle hooks are not called on a request-scoped class (since the NestJS 7 docs), Passport strategies and \`@Cron\` classes must act as singletons (since the 8 docs), and so must gateways (7 to 11; from 12 they support request-scoped providers). Nothing reports it: the class compiles, and the app starts. Where the docs of the project's NestJS version do not state a reason, the provider is "not checked". A \`@Processor\` is not reported: the queues page describes request-scoped consumers.

It reads each provider's scope: \`@Injectable({ scope: Scope.REQUEST })\`, \`@Inject(REQUEST)\` (and \`CONTEXT\` from \`@nestjs/graphql\`), and providers written \`{ provide, useClass, scope }\` or a factory that injects \`REQUEST\`. Request scope is carried up through constructor parameters typed with a class, and \`@Inject(TOKEN)\` with a token provided in the project. A \`Scope.TRANSIENT\` provider carries it too: Nest builds one for each consumer, from its own dependencies. \`@Inject(forwardRef(() => X))\` is read as \`X\`. A class from a package other than Nest's and TypeORM, injected by its type, has a scope stateward does not read: the provider that needs it is "not checked". The message prints the chain, and marks a \`durable\` provider.

The pack is experimental: its findings have not yet been measured on enough real projects.

## When it says “not checked”

- a provider that must be a singleton injects a token (\`@Inject("MAILER")\`) whose provider is not in the project;
- it injects, by its type, a class from a package other than Nest's and TypeORM (\`constructor(readonly redis: Redis)\`), and the project does not provide that class itself.

## What it does not catch

- providers of packages: they are taken as singletons;
- a context id strategy that makes \`durable\` providers singletons per tenant;
- providers registered under another token with \`useExisting\` chains longer than one step.

## Turn it on or off

\`\`\`ts
rules: { "nestjs/singleton-becomes-request-scoped": "off" } // or "warning"
\`\`\`
`;

export const singletonBecomesRequestScoped = defineRule<FileModel>({
  kind: "project",
  meta: {
    description:
      "A NestJS provider that must be a singleton (a Passport strategy, a class with `@Cron`, a gateway before NestJS 12, a class with lifecycle hooks, or one declared `Scope.DEFAULT`) that a request-scoped dependency makes request-scoped.",
    summary: "a provider that must be a singleton made request-scoped by a dependency",
    defaultSeverity: "error",
    tier: "core",
    group: "providers",
    explain: EXPLAIN,
  },
  summarize: (ctx) => readFile(ctx),
  check(summaries, ctx) {
    reportAll(ctx, scopeFindings(projectOf(summaries).files));
  },
});
