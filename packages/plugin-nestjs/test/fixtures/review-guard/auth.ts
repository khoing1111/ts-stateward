import { CanActivate, ExecutionContext, Injectable, SetMetadata } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { AuthGuard } from "@nestjs/passport";

export type AuthenticationGuard = { readonly __authenticates?: true } & object;
type Request = { user?: unknown; headers: Record<string, string | undefined> };
declare function verify(token: string): Promise<{ id: number }>;
declare function decode(token: string): { id: number };
declare function requestOf(context: ExecutionContext): Request;

export const REQUIRES_AUTH = "requiresAuth";
export const RequiresAuth = () => SetMetadata(REQUIRES_AUTH, true);

// 1. Opt-in auth: every route without @RequiresAuth() passes with no user.
@Injectable()
export class OptInGuard implements CanActivate, AuthenticationGuard {
  constructor(private readonly reflector: Reflector) {}
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (!this.reflector.get<boolean>(REQUIRES_AUTH, context.getHandler())) return true;
    const token = request.headers.authorization;
    if (token === undefined) return false;
    request.user = decode(token);
    return true;
  }
}

// 2. A conditional assignment written as an expression statement.
@Injectable()
export class MaybeGuard implements CanActivate, AuthenticationGuard {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const token = request.headers.authorization;
    token !== undefined && (request.user = decode(token));
    return true;
  }
}

// 3. Correct: a bad token returns false.
@Injectable()
export class FalseOnErrorGuard implements CanActivate, AuthenticationGuard {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    try {
      request.user = await verify(request.headers.authorization ?? "");
    } catch {
      return false;
    }
    return true;
  }
}

// 4. Correct: the request comes from a helper.
@Injectable()
export class HelperGuard implements CanActivate, AuthenticationGuard {
  canActivate(context: ExecutionContext): boolean {
    const request = requestOf(context);
    request.user = decode(request.headers.authorization ?? "");
    return true;
  }
}

// 5. Passport guard whose handleRequest never throws: lets a request through with no user.
@Injectable()
export class OptionalJwtGuard extends AuthGuard("jwt") implements AuthenticationGuard {
  handleRequest<TUser>(_err: unknown, user: TUser): TUser {
    return user;
  }
}

// 6. Sets undefined.
@Injectable()
export class ClearGuard implements CanActivate, AuthenticationGuard {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    request.user = undefined;
    return true;
  }
}
