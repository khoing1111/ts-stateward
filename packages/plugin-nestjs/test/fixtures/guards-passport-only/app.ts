import { Controller, Get, Injectable, Module, UseGuards } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AuthGuard } from "@nestjs/passport";

// Passport's guard and a class that extends it: nothing in the project says they authenticate.
@Injectable()
export class JwtAuthGuard extends AuthGuard("jwt") {}

@Controller("items")
export class ItemsController {
  @UseGuards(AuthGuard("jwt"))
  @Get()
  list() {
    return [];
  }

  @UseGuards(JwtAuthGuard)
  @Get("mine")
  mine() {
    return [];
  }

  @Get("open")
  open() {
    return [];
  }
}

@Module({ controllers: [ItemsController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
