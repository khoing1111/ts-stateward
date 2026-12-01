import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AccountsService } from "./user.js";
import { PlainController, UsersController } from "./users.controller.js";

@Module({ controllers: [UsersController, PlainController], providers: [AccountsService] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
