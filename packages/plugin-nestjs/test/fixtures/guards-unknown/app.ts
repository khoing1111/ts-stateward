import { CanActivate, Controller, Get, Injectable, Module, UseGuards } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

// A guard that is neither Passport's nor marked with `__authenticates`: what it checks is not known.
@Injectable()
export class SessionGuard implements CanActivate {
  canActivate(): boolean {
    return true;
  }
}

@Controller("items")
export class ItemsController {
  @UseGuards(SessionGuard)
  @Get()
  list() {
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
