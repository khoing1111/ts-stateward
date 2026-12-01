import { ClassSerializerInterceptor, Module, ValidationPipe } from "@nestjs/common";
import { NestFactory, Reflector } from "@nestjs/core";
import { LoggingInterceptor } from "./logging.js";
import { UsersController } from "./users.controller.js";

@Module({ controllers: [UsersController] })
export class AppModule {}

export async function bootstrap(): Promise<void> {
  // ghostfolio apps/api/src/main.ts:51: an app created only to read the config, then closed.
  const configApp = await NestFactory.create(AppModule);
  configApp.get(Reflector);
  await configApp.close();

  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  app.useGlobalPipes(new ValidationPipe());
  // nestjs-boilerplate src/main.ts:47: the serializer is the second interceptor.
  app.useGlobalInterceptors(
    new LoggingInterceptor(),
    new ClassSerializerInterceptor(app.get(Reflector)),
  );
  await app.listen(3000);
}
