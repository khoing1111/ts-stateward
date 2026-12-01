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

const providers: Provider[] = [{ provide: APP_GUARD, useClass: SessionGuard }, ...extra];

// A second use of the list: it may be changed there, so the provider is not read as the module's.
export const shared = providers;

const modules = [UsersModule];

// The imports are spread from a list: which modules the app loads is not read.
@Module({ imports: [...modules], controllers: [HealthController], providers })
export class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
