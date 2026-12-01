import { CanActivate, Controller, ExecutionContext, Get, Injectable, Module, UseGuards } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AuthGuard } from "@nestjs/passport";

type AuthenticationGuard = { readonly __authenticates?: true } & object;

// The project states this guard, so the rule reads the project.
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

  // Passport's guard, which the project has not stated: asked about once, for both routes.
  @UseGuards(AuthGuard("jwt"))
  @Get("mine")
  mine() {
    return [];
  }

  @UseGuards(AuthGuard("local"))
  @Get("local")
  local() {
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
