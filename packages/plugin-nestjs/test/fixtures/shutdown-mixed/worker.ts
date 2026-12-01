import { NestFactory } from "@nestjs/core";
import { WorkerModule } from "./providers.js";

async function run() {
  const worker = await NestFactory.createApplicationContext(WorkerModule);
  await worker.init();
}
void run();
