import { NestFactory } from "@nestjs/core";
import { AppModule } from "./providers.js";

export async function createApp() {
  const app = await NestFactory.create(AppModule);
  return app;
}
