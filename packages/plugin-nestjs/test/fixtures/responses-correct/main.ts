import { ClassSerializerInterceptor, Module } from "@nestjs/common";
import { NestFactory, Reflector } from "@nestjs/core";
import { AccountsService } from "./user.js";
import { UsersController } from "./users.controller.js";

@Module({ controllers: [UsersController], providers: [AccountsService] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));
  await app.listen(3000);
}
