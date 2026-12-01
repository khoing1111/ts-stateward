import { Controller, Get, Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AuthModule } from "./auth.js";

@Controller("users")
export class UsersController {
  @Get()
  list() {
    return [];
  }
}

const shared = [AuthModule];

// The imports are spread from a list: whether the app loads `AuthModule` is not read.
@Module({ imports: [...shared], controllers: [UsersController] })
export class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
