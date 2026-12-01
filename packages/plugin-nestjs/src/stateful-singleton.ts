import { defineRule } from "@stateward/core";
import type { FileModel } from "./model.js";
import { projectOf, reportAll } from "./project.js";
import { readFile } from "./read.js";
import { stateFindings } from "./scope.js";

const EXPLAIN = `# nestjs/stateful-singleton

A NestJS provider that is one instance for all requests and whose methods keep state between calls: they set a field, change a collection the class creates, or write a module variable.

\`\`\`ts example-bad
import { Injectable, Module } from "@nestjs/common";

@Injectable()
export class ReportService {
  private lastUser = "";

  run(user: string) {
    this.lastUser = user;
    return \`report for \${this.lastUser}\`;
  }
}

@Module({ providers: [ReportService] })
export class AppModule {}
\`\`\`

Pass the value as a parameter:

\`\`\`ts example-good
import { Injectable, Module } from "@nestjs/common";

@Injectable()
export class ReportService {
  run(user: string) {
    return \`report for \${user}\`;
  }
}

@Module({ providers: [ReportService] })
export class AppModule {}
\`\`\`

There is no quick fix: the choice between a parameter, \`AsyncLocalStorage\` and \`Owned<…>\` depends on whether the value belongs to one request. Data that belongs to one request goes in \`AsyncLocalStorage\`; a cache shared on purpose is typed \`Owned<…>\`, which this rule accepts (declared once in your project: \`type Owned<T> = T & { readonly "__guarantee:owned"?: true }\`, as for the ownership pack). A field filled once, lazily (\`this.client ??= …\`, or \`this.x = …\` under \`if (!this.x)\`), from nothing the method's parameters give, is such a cache: its fix names \`Owned<…>\` first, and for a promise it adds that a rejection stays cached until the field is cleared.

## Why it matters

Nest builds a provider once and gives the same instance to every request (run on NestJS 12.5.1: a second request read the user the first one set). A field one request sets is what a concurrent request reads, so data leaks between users, and a value kept in one process is missing in the next replica or after a restart. A service that keeps no state between calls can be scaled out and tested call by call.

It reads, in every method a request can run (not the constructor, \`onModuleInit\` or \`onApplicationBootstrap\`, which set the instance up):

- \`this.x = …\`, \`this.x += …\`, \`this.x++\`;
- \`this.x.y = …\` and \`this.x.push(…)\`, \`set\`, \`delete\`, \`clear\`, \`add\`, \`splice\`, \`sort\` and the other methods that change an array, \`Map\` or \`Set\`, when the class creates \`x\` itself (not injected);
- a module \`let\` assigned, or a module collection changed.

Calls on injected dependencies are not reported: their state is theirs. A provider that is request-scoped or transient, by its own declaration or through a dependency, is not reported. One finding per field, at its first write; the other writes are listed with it.

It is an add-on, off by default: many singletons keep state on purpose (a lazy client, a counter, a rate limiter). Turn it on with the \`addons\` line below, and type what is meant to be shared \`Owned<…>\`.

## When it says “not checked”

- the provider injects a token (\`@Inject("MAILER")\`) whose provider is not in the project, so whether it is request-scoped is not known.

## What it does not catch

- a write through a local alias (\`const list = this.items; list.push(x)\`);
- state kept in a package's object, or in a controller;
- a collection of a type of the project or a package (only arrays, \`Map\`, \`Set\`, \`WeakMap\` and \`WeakSet\`).

## Turn it on or off

\`\`\`ts
addons: ["nestjs/stateful-singleton"]
rules: { "nestjs/stateful-singleton": "error" } // on, as an error
\`\`\`
`;

export const statefulSingleton = defineRule<FileModel>({
  kind: "project",
  meta: {
    description:
      "A NestJS provider that is one instance for all requests and whose methods keep state between calls: they set a field, change a collection the class creates, or write a module variable.",
    summary: "a singleton provider whose methods keep state between calls",
    defaultSeverity: "warning",
    tier: "addon",
    addon: "stateful-singleton",
    group: "providers",
    explain: EXPLAIN,
  },
  summarize: (ctx) => readFile(ctx),
  check(summaries, ctx) {
    reportAll(ctx, stateFindings(projectOf(summaries).files));
  },
});
