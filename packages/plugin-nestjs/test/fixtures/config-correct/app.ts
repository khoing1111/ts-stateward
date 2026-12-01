// Probe: `nest3-config.ts`: `typed get("PORT", { infer: true })` reads
// the validated value.
import { Inject, Injectable, Module } from "@nestjs/common";
import { ConfigModule, ConfigService, ConfigType, registerAs } from "@nestjs/config";

export type Env = { PORT: string; TTL: number };

export const validate = (raw: Record<string, unknown>): Env => ({
  PORT: String(raw.PORT),
  TTL: Number(raw.TTL),
});

export const database = registerAs("database", () => ({ url: "postgres://localhost/app" }));

@Injectable()
export class CacheService {
  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly plain: ConfigService,
    @Inject(database.KEY) private readonly db: ConfigType<typeof database>,
  ) {}

  ttl() {
    return this.config.get("TTL", { infer: true });
  }

  port() {
    return this.plain.get<string>("PORT");
  }

  url() {
    return this.db.url;
  }
}

@Module({
  imports: [ConfigModule.forRoot({ validate: validate, load: [database] })],
  providers: [CacheService],
})
export class AppModule {}
