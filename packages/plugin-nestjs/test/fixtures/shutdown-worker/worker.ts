import {
  BeforeApplicationShutdown,
  Injectable,
  Module,
  OnApplicationShutdown,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

@Injectable()
export class Consumer implements BeforeApplicationShutdown, OnApplicationShutdown {
  beforeApplicationShutdown() {
    console.log("stop pulling messages");
  }

  onApplicationShutdown() {
    console.log("closing the subscription");
  }
}

@Module({ providers: [Consumer] })
export class WorkerModule {}

async function run() {
  const context = await NestFactory.createApplicationContext(WorkerModule);
  context.get(Consumer);
}
void run();
