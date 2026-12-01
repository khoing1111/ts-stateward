// Probe: `nest3-guards.ts` (NestJS 12.5.1, @nestjs/passport 12.0.2).
import {
  applyDecorators,
  createParamDecorator,
  ExecutionContext,
  Injectable,
  SetMetadata,
  UseGuards,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { AuthGuard } from "@nestjs/passport";

/** A guard the project states as authenticating: `__authenticates`. */
export type AuthenticationGuard = { readonly __authenticates?: true } & object;

export const IS_PUBLIC = "isPublic";
export const Public = () => SetMetadata(IS_PUBLIC, true);

// G1 in the probe: a class-level `@Public()` read with `get` on the handler only → 401.
@Injectable()
export class JwtAuthGuard extends AuthGuard("jwt") implements AuthenticationGuard {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    if (this.reflector.get<boolean>(IS_PUBLIC, context.getHandler())) return true;
    return super.canActivate(context);
  }
}

// "no guard: createParamDecorator user" in the probe → `undefined`.
export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<{ account?: unknown }>().account,
);

// "applyDecorators(UseGuards(AuthGuard))" in the probe → 401 without a user.
export const Auth = () => applyDecorators(UseGuards(JwtAuthGuard));
