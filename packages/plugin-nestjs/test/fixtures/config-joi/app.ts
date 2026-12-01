// Probe: `nest3-config.ts`: under Joi, `get<number>("TTL")` is the
// number 60 (Joi converts), but no type says so.
import { Injectable, Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import Joi from "joi";

@Injectable()
export class CacheService {
  constructor(private readonly config: ConfigService) {}

  ttl() {
    return this.config.get("TTL");
  }
}

@Module({
  imports: [
    ConfigModule.forRoot({ validationSchema: Joi.object({ TTL: Joi.number().default(60) }) }),
  ],
  providers: [CacheService],
})
export class AppModule {}
