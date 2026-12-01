// The NestJS docs say `ValidationPipe` skips the native types and validates classes; whether it
// validates a `Date`, a class of the platform, they do not say.
import { Body, Controller, Module, Post, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

@Controller("events")
export class EventsController {
  @Post()
  create(@Body() at: Date) {
    return { at };
  }
}

@Module({ controllers: [EventsController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe());
  await app.listen(3000);
}
