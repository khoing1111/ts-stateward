import { BadRequestException, Module, StandardSchemaValidationPipe } from "@nestjs/common";
import { APP_PIPE, NestFactory } from "@nestjs/core";
import { OrdersController } from "./orders.controller.js";

// immich server/src/middleware/global-validation.pipe.ts:3, given as `APP_PIPE` in
// server/src/app.module.ts:53.
export class GlobalValidationPipe extends StandardSchemaValidationPipe {
  constructor() {
    super({
      validateCustomDecorators: true,
      exceptionFactory: (issues) => new BadRequestException({ errors: issues }),
    });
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
