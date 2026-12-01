import { Module, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { OrdersController, StrictController } from "./orders.controller.js";

@Module({ controllers: [OrdersController, StrictController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  // Probe slice2.ts P13: without `whitelist`, `{ admin: true }` reaches the handler.
  app.useGlobalPipes(new ValidationPipe({ transform: true }));
  await app.listen(3000);
}
