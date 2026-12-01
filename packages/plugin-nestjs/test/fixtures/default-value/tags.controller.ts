import { Controller, DefaultValuePipe, Get, Module, Query, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

@Controller("tags")
export class TagsController {
  // What `transform` gives `DefaultValuePipe` for a non-number the docs do not say.
  @Get()
  list(@Query("limit", new DefaultValuePipe(7)) limit: number, @Query("page") page: number) {
    return [limit, page];
  }
}

@Module({ controllers: [TagsController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
  await app.listen(3000);
}
