import { Module, ValidationPipe } from "@nestjs/common";
import type { ValidationPipeOptions } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { NotesController } from "./notes.controller.js";

@Module({ controllers: [NotesController] })
class AppModule {}

function pipeOptions(): ValidationPipeOptions {
  return { transform: true };
}

export async function bootstrap(strict: boolean): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe(pipeOptions()));
  if (strict) app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
  await app.listen(3000);
}
