import { Module } from "@nestjs/common";
import { APP_GUARD, NestFactory } from "@nestjs/core";
import { JwtAuthGuard } from "./auth.js";
import {
  HealthController,
  KeysController,
  ReportsController,
  UsersController,
} from "./users.controller.js";

@Module({
  controllers: [UsersController, HealthController, ReportsController, KeysController],
  providers: [{ provide: APP_GUARD, useClass: JwtAuthGuard }],
})
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
