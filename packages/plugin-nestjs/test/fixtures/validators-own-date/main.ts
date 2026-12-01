import { Body, Controller, Module, Post, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { SendDto } from "./dto.js";

@Controller("messages")
export class MessagesController {
  @Post()
  send(@Body() dto: SendDto) {
    return dto;
  }
}

@Module({ controllers: [MessagesController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ transform: true }));
  await app.listen(3000);
}
