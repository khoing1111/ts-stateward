import { CanActivate, ExecutionContext, Injectable, Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";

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

// No app imports this module: the guard it provides guards nothing.
@Module({ providers: [{ provide: APP_GUARD, useClass: SessionGuard }] })
export class LegacyAuthModule {}
