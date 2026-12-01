// Probe: `nest3-guards.ts` (NestJS 12.5.1, @nestjs/passport 12.0.2).
import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  Injectable,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { AuthGuard } from "@nestjs/passport";

export const IS_PUBLIC = "isPublic";
export const Public = () => SetMetadata(IS_PUBLIC, true);
export const Open = Reflector.createDecorator<boolean>();

// G2 and G3 in the probe: a class-level `@Public()` and a `createDecorator` mark, read with
// `getAllAndOverride` on the handler and the class → 200 without a user.
@Injectable()
export class JwtAuthGuard extends AuthGuard("jwt") implements AuthenticationGuard {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()])) {
      return true;
    }
    if (this.reflector.getAllAndOverride(Open, [context.getHandler(), context.getClass()])) return true;
    return super.canActivate(context);
  }
}

/** A guard that sets `request.user`: stated, so its routes count as authenticated. */
export type AuthenticationGuard = { readonly __authenticates?: true } & object;

@Injectable()
export class ApiKeyGuard implements CanActivate, AuthenticationGuard {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ user?: unknown; headers: Record<string, string> }>();
    request.user = { key: request.headers["x-key"] };
    return request.user !== undefined;
  }
}

export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<{ user?: unknown }>().user,
);
