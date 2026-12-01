import { Controller, DefaultValuePipe, Get, Module, Query, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

@Controller("tags")
export class TagsController {
  // Without `transform`, a sent value stays a string: `DefaultValuePipe` replaces only
  // a missing one.
  @Get()
  list(@Query("limit", new DefaultValuePipe(7)) limit: number) {
    return limit;
  }
}

@Module({ controllers: [TagsController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
  await app.listen(3000);
}
