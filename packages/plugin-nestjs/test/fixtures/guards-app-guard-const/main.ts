import { CanActivate, ExecutionContext, Controller, Get, Injectable, Module, Provider } from "@nestjs/common";
import { APP_GUARD, NestFactory } from "@nestjs/core";
import { UsersModule } from "./users.js";

/** A guard the project states as authenticating: `__authenticates`. */
export type AuthenticationGuard = { readonly __authenticates?: true } & object;

@Injectable()
export class SessionGuard implements CanActivate, AuthenticationGuard {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ user?: unknown }>();
    request.user = { id: "1" };
    return true;
  }
}

@Controller("health")
export class HealthController {
  @Get()
  read() {
    return "ok";
  }
}

const extra: Provider[] = [];

// The guard is in the root module's providers, through a `const` the module uses once: it guards
// every route the app serves, whatever its imports are.
const providers: Provider[] = [{ provide: APP_GUARD, useClass: SessionGuard }, ...extra];

const modules = [UsersModule];

// The imports are spread from a list: which modules the app loads is not read.
@Module({ imports: [...modules], controllers: [HealthController], providers })
export class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
