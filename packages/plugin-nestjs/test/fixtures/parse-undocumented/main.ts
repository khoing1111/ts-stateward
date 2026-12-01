// The NestJS docs list `ParseFloatPipe` among the built-in pipes but do not say what it returns.
import { Controller, Get, Module, ParseFloatPipe, Query, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

@Controller("prices")
export class PricesController {
  @Get()
  list(@Query("ratio", ParseFloatPipe) ratio: number) {
    return ratio;
  }
}

@Module({ controllers: [PricesController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe());
  await app.listen(3000);
}
