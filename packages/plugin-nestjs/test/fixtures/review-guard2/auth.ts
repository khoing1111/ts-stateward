import { createParamDecorator, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { AuthGuard, PassportStrategy } from "@nestjs/passport";
export type AuthenticationGuard = { readonly __authenticates?: true } & object;
class Strategy { constructor(..._args: unknown[]) {} }
export type Payload = { sub: string };
export type Admin = { admin: true; level: number };
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, "jwt") {
  validate(): Payload { return { sub: "1" }; }
}
// 1. throws on an error only
@Injectable()
export class ErrOnly extends AuthGuard("jwt") implements AuthenticationGuard {
  handleRequest<TUser = Payload>(err: Error | null, user: TUser): TUser { if (err) throw err; return user; }
}
// 2. the throw is caught
@Injectable()
export class Swallow extends AuthGuard("jwt") implements AuthenticationGuard {
  handleRequest<TUser = Payload>(_err: unknown, user: TUser): TUser {
    try { if (!user) throw new UnauthorizedException(); } catch { /* ignore */ }
    return user;
  }
}
// 3. throws only in one mode
@Injectable()
export class Mode extends AuthGuard("jwt") implements AuthenticationGuard {
  strict = false;
  handleRequest<TUser = Payload>(_err: unknown, user: TUser): TUser {
    if (!user && this.strict) throw new UnauthorizedException();
    return user;
  }
}
// 4. the throw is in a callback never called
@Injectable()
export class Callback extends AuthGuard("jwt") implements AuthenticationGuard {
  handleRequest<TUser = Payload>(_err: unknown, user: TUser): TUser {
    const fail = () => { if (!user) throw new UnauthorizedException(); };
    void fail;
    return user;
  }
}
// 5. correct: the docs form
@Injectable()
export class Docs extends AuthGuard("jwt") implements AuthenticationGuard {
  handleRequest<TUser = Payload>(err: Error | null, user: TUser): TUser {
    if (err || !user) { throw err || new UnauthorizedException(); }
    return user;
  }
}
// 5b. correct: the docs form in a `try` whose `finally` does nothing
@Injectable()
export class Finally extends AuthGuard("jwt") implements AuthenticationGuard {
  handleRequest<TUser = Payload>(err: Error | null, user: TUser): TUser {
    try {
      if (err || !user) throw err ?? new UnauthorizedException();
    } finally {
      // nothing to release
    }
    return user;
  }
}
// 6. correct: awaits Passport, then returns true
@Injectable()
export class Awaits extends AuthGuard("jwt") implements AuthenticationGuard {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    await super.canActivate(context);
    return true;
  }
}
// 7. swallows Passport's rejection
@Injectable()
export class Lenient extends AuthGuard("jwt") implements AuthenticationGuard {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    return (super.canActivate(context) as Promise<boolean>).catch(() => true);
  }
}
// 8. the type parameter's default differs from what the handler declares
@Injectable()
export class Maps extends AuthGuard("jwt") {
  handleRequest<TUser = Admin>(err: Error | null, user: TUser): TUser { if (err || !user) throw err; return user; }
}
// 9. base class carries handleRequest
export class LooseBase extends AuthGuard("jwt") {
  handleRequest<TUser = Payload>(_err: unknown, user: TUser): TUser { return user; }
}
@Injectable()
export class Child extends LooseBase implements AuthenticationGuard {}
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().user);
