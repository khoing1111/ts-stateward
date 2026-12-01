// One project function deep: `setupApp(app)` enables the hooks.
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./providers.js";

function setupApp(app: INestApplication) {
  app.enableShutdownHooks();
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  setupApp(app);
  await app.listen(3000);
}
void bootstrap();
