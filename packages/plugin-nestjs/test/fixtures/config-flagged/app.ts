import { Injectable, Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { Env, validate } from "./env.js";

// A subclass of `ConfigService` with no `K`: its reads are read through the class it extends.
@Injectable()
export class Settings extends ConfigService {}

@Injectable()
export class CacheService {
  constructor(
    private readonly config: ConfigService,
    private readonly typed: ConfigService<Env, true>,
    private readonly settings: Settings,
  ) {}

  ttl() {
    return this.config.get<number>("TTL");
  }

  port() {
    return this.config.get("PROT");
  }

  url() {
    return this.config.get("DB_URL");
  }

  typedTtl() {
    return this.typed.get<number>("TTL");
  }

  other() {
    return this.config.getOrThrow("SECRET_KEY");
  }

  region() {
    const local = this.settings;
    return local.get("REGION");
  }
}

@Module({ imports: [ConfigModule.forRoot({ validate })], providers: [CacheService] })
export class AppModule {}
