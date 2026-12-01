import { Injectable, Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

@Injectable()
export class SeedService {
  run(): Promise<void> {
    return Promise.resolve();
  }
}

@Module({ providers: [SeedService] })
class SeedModule {}

// nestjs-boilerplate src/database/seeds/relational/run-seed.ts:8: a seed runner serves nothing.
const runSeed = async (): Promise<void> => {
  const app = await NestFactory.create(SeedModule);
  await app.get(SeedService).run();
  await app.close();
};

void runSeed();
