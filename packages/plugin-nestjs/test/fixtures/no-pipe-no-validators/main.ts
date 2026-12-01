import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { ArticlesController } from "./articles.controller.js";

@Module({ controllers: [ArticlesController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
