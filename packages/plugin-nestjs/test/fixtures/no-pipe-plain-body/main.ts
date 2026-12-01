import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { UnsubscribeController } from "./unsubscribe.controller.js";

@Module({ controllers: [UnsubscribeController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
