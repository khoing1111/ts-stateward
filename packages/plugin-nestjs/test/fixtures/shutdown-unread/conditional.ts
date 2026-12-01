import { NestFactory } from "@nestjs/core";
import { AppModule } from "./providers.js";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  if (process.env.GRACEFUL === "1") app.enableShutdownHooks();
  await app.listen(3000);
}
void bootstrap();
