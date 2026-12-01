// As `config-correct`, plus a project's own `process`: its `env` is not the environment, so
// reading it is not a read of `process.env` outside the config.
import { Inject, Injectable, Module } from "@nestjs/common";
import { ConfigModule, ConfigService, ConfigType, registerAs } from "@nestjs/config";

export type Env = { PORT: string; TTL: number };

export const validate = (raw: Record<string, unknown>): Env => ({
  PORT: String(raw.PORT),
  TTL: Number(raw.TTL),
});

const process = { env: { REGION: "eu" } };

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

  region() {
    return process.env.REGION;
  }
}

@Module({
  imports: [ConfigModule.forRoot({ validate: validate, load: [database] })],
  providers: [CacheService],
})
export class AppModule {}
