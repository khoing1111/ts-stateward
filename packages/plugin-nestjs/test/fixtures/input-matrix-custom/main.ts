import { Module, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { MatrixController } from "./matrix.controller.js";

@Module({ controllers: [MatrixController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ validateCustomDecorators: true }));
  await app.listen(3000);
}
