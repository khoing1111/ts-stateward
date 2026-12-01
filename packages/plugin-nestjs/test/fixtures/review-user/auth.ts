import { CanActivate, createParamDecorator, ExecutionContext, Injectable } from "@nestjs/common";
import { AuthGuard, PassportStrategy } from "@nestjs/passport";
import type { User, Loose } from "./payload.js";

class Strategy { constructor(..._args: unknown[]) {} }
type Request = { user?: unknown; headers: Record<string, string | undefined> };

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, "jwt") {
  async validate(payload: { sub: string }): Promise<User> { return { sub: payload.sub }; }
}
@Injectable()
export class LooseStrategy extends PassportStrategy(Strategy, "loose") {
  validate(): Loose { return { sub: "1", email: undefined }; }
}
@Injectable()
export class MixedStrategy extends PassportStrategy(Strategy, "mixed") {
  validate(): Promise<User> | User { return { sub: "1" }; }
}
const NAME = "dyn" + "";
@Injectable()
export class DynStrategy extends PassportStrategy(Strategy, NAME) {
  validate(): User { return { sub: "1" }; }
}

// Not an authentication guard: replaces request.user after Passport set it.
@Injectable()
export class EnrichGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    request.user = { id: 1, roles: ["a"] };
    return true;
  }
}

// The override signature @nestjs/passport declares.
@Injectable()
export class GenericGuard extends AuthGuard("jwt") {
  handleRequest<TUser = User>(_err: unknown, user: unknown): TUser {
    return user as TUser;
  }
}
// Optional auth: never throws.
@Injectable()
export class OptionalGuard extends AuthGuard("jwt") {
  handleRequest<TUser = User | null>(_err: unknown, user: User | false): TUser {
    return (user === false ? null : user) as TUser;
  }
}

export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<Request>().user,
);
// The NestJS docs' decorator.
export const DocsUser = createParamDecorator((data: string | undefined, ctx: ExecutionContext) => {
  const request = ctx.switchToHttp().getRequest();
  const user = request.user;
  return data ? user?.[data] : user;
});
