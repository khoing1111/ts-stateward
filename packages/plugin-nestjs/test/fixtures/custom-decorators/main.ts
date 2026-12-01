import { Controller, Get, Module, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { IsString } from "class-validator";
import {
  AuthWorkspace,
  CurrentUserId,
  Elsewhere,
  Filter,
  Locale,
  Whole,
} from "./decorators.js";

export class ItemDto {
  @IsString()
  id!: string;
}

@Controller("items")
export class ItemsController {
  @Get("workspace")
  workspace(@AuthWorkspace() workspace: ItemDto) {
    return workspace;
  }

  @Get("user")
  user(@CurrentUserId() id: ItemDto) {
    return id;
  }

  @Get("filter")
  filter(@Filter() filter: ItemDto) {
    return filter;
  }

  @Get("locale")
  locale(@Locale() locale: ItemDto) {
    return locale;
  }

  @Get("whole")
  whole(@Whole() whole: ItemDto) {
    return whole;
  }

  @Get("elsewhere")
  elsewhere(@Elsewhere() elsewhere: ItemDto) {
    return elsewhere;
  }
}

@Module({ controllers: [ItemsController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
  await app.listen(3000);
}
