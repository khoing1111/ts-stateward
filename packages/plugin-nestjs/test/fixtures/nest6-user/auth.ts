import { createParamDecorator, ExecutionContext, Injectable } from "@nestjs/common";
import { PassportStrategy } from "@nestjs/passport";
import type { User } from "./payload.js";

class Strategy {
  constructor(..._args: unknown[]) {}
}
type Request = { user?: unknown };

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, "jwt") {
  validate(): User {
    return { sub: "1" };
  }
}

export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<Request>().user,
);
