import { Body, Controller, Module, Post, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { IsString } from "class-validator";

export class UpdateUserDto {
  @IsString()
  username!: string;

  bio!: string;
}

@Controller("user")
export class UserController {
  @Post()
  update(@Body() body: UpdateUserDto) {
    return body;
  }
}

@Module({ controllers: [UserController] })
class AppModule {}

// `whitelist` alone: a property without a validator is removed from the body, not rejected.
export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
  await app.listen(3000);
}
