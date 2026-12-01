import { Module, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { ReportsController } from "./reports.controller.js";

@Module({ controllers: [ReportsController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  // No `transform`: implicit conversion still runs before validation.
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transformOptions: { enableImplicitConversion: true } }),
  );
  await app.listen(3000);
}
