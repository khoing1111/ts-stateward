import { Body, Controller, Module, Patch, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { UpdateNameDto } from "./dto.js";

@Controller("names")
export class NamesController {
  @Patch()
  rename(@Body() body: UpdateNameDto) {
    return body;
  }
}

@Module({ controllers: [NamesController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
  await app.listen(3000);
}
