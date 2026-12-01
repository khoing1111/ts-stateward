import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { EventsController } from "./events.controller.js";

@Module({ controllers: [EventsController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
