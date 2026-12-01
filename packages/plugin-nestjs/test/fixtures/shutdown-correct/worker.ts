// Probe: `nest4-shutdown.ts`: `app.close()` in the project's own SIGTERM handler ran every hook.
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./providers.js";

async function run() {
  const worker = await NestFactory.createApplicationContext(AppModule);
  process.on("SIGTERM", () => {
    void worker.close();
  });
}
void run();
