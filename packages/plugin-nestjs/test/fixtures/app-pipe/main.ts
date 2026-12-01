import { Module, ValidationPipe } from "@nestjs/common";
import { APP_PIPE, NestFactory } from "@nestjs/core";
import { OrdersController } from "./orders.controller.js";

@Module({
  controllers: [OrdersController],
  providers: [{ provide: APP_PIPE, useValue: new ValidationPipe({ whitelist: true }) }],
})
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
