import { createParamDecorator, ExecutionContext, Injectable } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import type { User } from "./payload.js";

type Request = { user?: unknown };
/** No user, named by an alias: read from its type, `null`. */
export type NoUser = null;

// Optional auth: never throws.
@Injectable()
export class OptionalGuard extends AuthGuard("jwt") {
  handleRequest<TUser = User | NoUser>(_err: unknown, user: User | false): TUser {
    return (user === false ? null : user) as TUser;
  }
}

export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<Request>().user,
);
