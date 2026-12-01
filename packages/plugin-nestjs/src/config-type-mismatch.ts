import { defineRule } from "@stateward/core";
import { configFindings } from "./config.js";
import type { FileModel } from "./model.js";
import { readFile } from "./read.js";
import { projectOf } from "./project.js";

const EXPLAIN = `# nestjs/config-type-mismatch

A \`ConfigService\` read that the config's validated type does not back: \`get<T>\` with a \`T\` other than the type's, or, as info, a \`get("KEY")\` on an untyped \`ConfigService\`, which returns \`any\`.

\`\`\`ts example-bad
import { Injectable, Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";

export type Env = { PORT: string; TTL: string };

export function validate(raw: Record<string, unknown>): Env {
  return { PORT: String(raw.PORT ?? "3000"), TTL: String(raw.TTL ?? "60") };
}

@Injectable()
export class CacheService {
  constructor(private readonly config: ConfigService) {}

  ttl() {
    return this.config.get<number>("TTL");
  }

  port() {
    return this.config.get("PROT");
  }
}

@Module({ imports: [ConfigModule.forRoot({ validate })], providers: [CacheService] })
export class AppModule {}
\`\`\`

Inject the typed service and read with \`{ infer: true }\`; convert in \`validate\`:

\`\`\`ts example-good
import { Injectable, Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";

export type Env = { PORT: string; TTL: number };

export function validate(raw: Record<string, unknown>): Env {
  return { PORT: String(raw.PORT ?? "3000"), TTL: Number(raw.TTL ?? 60) };
}

@Injectable()
export class CacheService {
  constructor(private readonly config: ConfigService<Env, true>) {}

  ttl() {
    return this.config.get("TTL", { infer: true });
  }

  port() {
    return this.config.get("PORT", { infer: true });
  }
}

@Module({ imports: [ConfigModule.forRoot({ validate })], providers: [CacheService] })
export class AppModule {}
\`\`\`

There is no quick fix: the choice between converting the value in \`validate\` and reading it as the type \`validate\` gives depends on the code that reads it.

## Why it matters

\`ConfigService.get<T>("KEY")\` asserts \`T\`; it does not convert. When \`validate\` returns \`TTL\` as a string, \`get<number>("TTL")\` is typed \`number\` and is the string \`"60"\`. On an untyped \`ConfigService\`, a misspelled key compiles and reads \`undefined\`, and \`get("KEY")\` returns \`any\`. \`ConfigService<Env, true>\` with \`{ infer: true }\` makes TypeScript check both.

The config's type is what \`ConfigModule.forRoot({ validate })\` returns, when \`validate\` declares its return type, or the \`K\` of a \`ConfigService<K>\`. \`registerAs\` with \`ConfigType<typeof config>\` is typed by TypeScript and has nothing to report.

The pack is experimental: its findings have not yet been measured on enough real projects.

## When it says “not checked”

- \`forRoot\` validates with a Joi \`validationSchema\`: Joi gives \`ConfigService\` no type, so no read is checked;
- \`validate\` has no declared return type;
- a key that is not a string literal (\`config.get(name)\`), with a validated type;
- a key the validated type does not have: \`ConfigService.get\` reads it from \`process.env\`, unvalidated, so what it holds is not checked (with \`load\`, the loaded configs may add it).

## What it does not catch

- \`process.env\` read directly;
- whether a variable is set when the app runs;
- keys that are not string literals, without a validated type.

## Turn it on or off

\`\`\`ts
rules: { "nestjs/config-type-mismatch": "off" } // or "warning"
\`\`\`
`;

export const configTypeMismatch = defineRule<FileModel>({
  kind: "project",
  meta: {
    description:
      "A `ConfigService` read that the config's validated type does not back: `get<T>` with a `T` other than the type's, or, as info, a `get(\"KEY\")` on an untyped `ConfigService`, which returns `any`.",
    summary: "a `ConfigService` read the validated config type does not back",
    defaultSeverity: "error",
    tier: "core",
    group: "config",
    explain: EXPLAIN,
  },
  summarize: (ctx) => readFile(ctx),
  check(summaries, ctx) {
    const found = configFindings(projectOf(summaries).files);
    for (const problem of found.problems) ctx.report(problem);
    for (const info of found.infos) ctx.report({ ...info, severity: "info" });
    for (const unknown of found.unknowns) ctx.unknown(unknown);
  },
});
