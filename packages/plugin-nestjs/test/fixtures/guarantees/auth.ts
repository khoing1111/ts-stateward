// What the routes' guards set as `request.user`. Probe: nest5-guarantees.ts (NestJS 12.5.1,
// @nestjs/passport 12.0.2): `request.user` is what `validate()` returns (P0), what an
// overridden `handleRequest` returns instead (P1), and `undefined` on a public route (P3).
import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  Injectable,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { AuthGuard, PassportStrategy } from "@nestjs/passport";

class Strategy {
  constructor(..._args: unknown[]) {}
}

export type JwtPayload = { sub: string; email: string };
export type User = { sub: string; email: string; roles: string[] };
export type Reader = { id: number; reader: true };

// `current-user-type`, holds and broken: `validate()` returns a `JwtPayload`.
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, "jwt") {
  async validate(payload: { sub: string; email: string }): Promise<JwtPayload | false> {
    return payload.sub === "" ? false : { sub: payload.sub, email: payload.email };
  }
}

// `current-user-type`, not proven: `validate()` declares no return type.
@Injectable()
export class ApiKeyStrategy extends PassportStrategy(Strategy, "api-key") {
  validate(key: string) {
    return { key };
  }
}

export const IS_PUBLIC = "isPublic";
export const Public = () => SetMetadata(IS_PUBLIC, true);

@Injectable()
export class JwtAuthGuard extends AuthGuard("jwt") implements AuthenticationGuard {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    return super.canActivate(context);
  }
}

// `handleRequest` replaces what the strategy returns (probe P1).
@Injectable()
export class ReaderGuard extends AuthGuard("jwt") {
  handleRequest<TUser = Reader>(_error: unknown, user: JwtPayload | false): TUser {
    if (user === false) throw new Error("no user");
    const reader: Reader = { id: Number(user.sub), reader: true };
    return reader as TUser;
  }
}

/** Marks a guard that sets `request.user`. */
export type AuthenticationGuard = { readonly __authenticates?: true } & object;

type Request = { user?: unknown; headers: Record<string, string | undefined> };

// `guard-sets-user`, holds: the NestJS docs' guard, which sets `request.user` in a `try`.
@Injectable()
export class SessionGuard implements CanActivate, AuthenticationGuard {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const token = request.headers.authorization;
    if (token === undefined) throw new Error("no token");
    try {
      request["user"] = await verify(token);
    } catch {
      throw new Error("bad token");
    }
    return true;
  }
}

// `guard-sets-user`, broken: lets a request through with no user.
@Injectable()
export class HeaderGuard implements CanActivate, AuthenticationGuard {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (request.headers["x-internal"] === "1") return true;
    request.user = { internal: false };
    return true;
  }
}

// `guard-sets-user`, not proven: what `canActivate` returns comes from another function.
@Injectable()
export class DelegatingGuard implements CanActivate, AuthenticationGuard {
  canActivate(context: ExecutionContext): boolean {
    return check(context);
  }
}

declare function verify(token: string): Promise<User>;
declare function check(context: ExecutionContext): boolean;

export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<Request>().user,
);
