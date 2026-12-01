// `typed-config`: `validate` declares `Env`, so every `ConfigService` read is checked against it.
// A read through an untyped `ConfigService` returns `any`, and `process.env` outside the config
// is not covered: both are listed as not checked.
import { Injectable, Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";

export type Env = { PORT: string; TTL: number };

export function validate(raw: Record<string, unknown>): Env {
  return { PORT: String(raw.PORT ?? process.env.DEFAULT_PORT), TTL: Number(raw.TTL) };
}

@Injectable()
export class CacheService {
  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly plain: ConfigService,
  ) {}

  ttl() {
    return this.config.get("TTL", { infer: true });
  }

  port() {
    return this.plain.get("PORT");
  }
}

@Module({ imports: [ConfigModule.forRoot({ validate })], providers: [CacheService] })
export class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(process.env.PORT ?? 3000);
}
