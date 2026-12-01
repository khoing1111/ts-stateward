import { CanActivate, Controller, ExecutionContext, Get, Injectable, Module, UseGuards } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

type AuthenticationGuard = { readonly __authenticates?: true } & object;

@Injectable()
export class SessionGuard implements CanActivate, AuthenticationGuard {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ user?: unknown }>();
    request.user = { session: true };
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

  @Get("health")
  // stateward-ignore nestjs/unauthenticated-route: a health check is public
  health() {
    return "ok";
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
