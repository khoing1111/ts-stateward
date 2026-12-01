import { Module, ValidationPipe } from "@nestjs/common";
import { APP_PIPE, NestFactory } from "@nestjs/core";
import { OrdersController } from "./orders.controller.js";

// A project subclass of `ValidationPipe` given as `APP_PIPE`, as immich does with its own pipe
// (server/src/app.module.ts:53): the options are the ones its constructor passes to `super`.
export class GlobalValidationPipe extends ValidationPipe {
  constructor() {
    super({ transform: true, whitelist: true });
  }
}

@Module({
  controllers: [OrdersController],
  providers: [{ provide: APP_PIPE, useClass: GlobalValidationPipe }],
})
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
