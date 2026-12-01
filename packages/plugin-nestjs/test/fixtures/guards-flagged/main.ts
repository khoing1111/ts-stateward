import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { HealthController } from "./health.controller.js";
import { UsersController } from "./users.controller.js";

@Module({ controllers: [UsersController, HealthController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
