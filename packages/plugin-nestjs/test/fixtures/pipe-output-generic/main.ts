import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { ItemsController } from "./items.controller.js";

@Module({ controllers: [ItemsController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
