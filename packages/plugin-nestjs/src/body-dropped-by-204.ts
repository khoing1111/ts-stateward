import { defineRule } from "@stateward/core";
import type { FileModel } from "./model.js";
import { projectOf } from "./project.js";
import { readFile } from "./read.js";
import { droppedBodyFindings } from "./responses.js";

const EXPLAIN = `# nestjs/body-dropped-by-204

A NestJS handler with \`@HttpCode(204)\` that returns a value: a 204 response has no body, so the value is never sent.

\`\`\`ts example-bad
import { Controller, Delete, HttpCode, Module, Param } from "@nestjs/common";

@Controller("users")
export class UsersController {
  @Delete(":id")
  @HttpCode(204)
  remove(@Param("id") id: string) {
    return { removed: id };
  }
}

@Module({ controllers: [UsersController] })
export class AppModule {}
\`\`\`

Return nothing:

\`\`\`ts example-good
import { Controller, Delete, HttpCode, Module, Param } from "@nestjs/common";

@Controller("users")
export class UsersController {
  @Delete(":id")
  @HttpCode(204)
  remove(@Param("id") id: string): void {
    console.log("removed", id);
  }
}

@Module({ controllers: [UsersController] })
export class AppModule {}
\`\`\`

There is no quick fix: the choice between returning nothing and sending the value with status 200 depends on the client.

## Why it matters

RFC 9110 says a 204 response has no content, and Nest sends none: the client gets an empty body whatever the handler returns. A client written against the handler's return type reads nothing. This is a warning: often nobody needs the value.

It reads \`@HttpCode(204)\` and \`@HttpCode(HttpStatus.NO_CONTENT)\`, and the handler's declared return type, or the types of its \`return\` statements: \`void\`, \`undefined\` and a promise of either send nothing.

The pack is experimental: its findings have not yet been measured on enough real projects.

## What it does not catch

- a status set at run time (\`res.status(204)\`, an interceptor);
- a handler that returns \`any\`.

## Turn it on or off

\`\`\`ts
rules: { "nestjs/body-dropped-by-204": "off" } // or "error"
\`\`\`
`;

export const bodyDroppedBy204 = defineRule<FileModel>({
  kind: "project",
  meta: {
    description:
      "A NestJS handler with `@HttpCode(204)` that returns a value: a 204 response has no body, so the value is never sent.",
    summary: "a handler with `@HttpCode(204)` that returns a value",
    defaultSeverity: "warning",
    tier: "core",
    group: "responses",
    explain: EXPLAIN,
  },
  summarize: (ctx) => readFile(ctx),
  check(summaries, ctx) {
    for (const problem of droppedBodyFindings(projectOf(summaries).model.routes)) {
      ctx.report(problem);
    }
  },
});
