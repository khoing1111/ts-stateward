import { CanActivate, Controller, Get, Module, SetMetadata, UseGuards } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

type AuthenticationGuard = { readonly __authenticates?: true } & object;

export class SessionGuard implements CanActivate, AuthenticationGuard {
  canActivate(): boolean {
    return true;
  }
}

// A guard object, not a guard class: stateward does not read it.
const guards: { audit: CanActivate } = { audit: { canActivate: () => true } };

@Controller("health")
@SetMetadata("public", true)
export class HealthController {
  @Get()
  check() {
    return "ok";
  }
}

@Controller("users")
@UseGuards(SessionGuard)
export class UsersController {
  @Get()
  list() {
    return [];
  }
}

@Module({ controllers: [HealthController, UsersController] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalGuards(guards.audit);
  await app.listen(3000);
}
