// A strategy no route's guard names, while a route reads `request.user` off `@Req()`: the
// strategy is not listed as unused.
import { CanActivate, Controller, ExecutionContext, Get, Injectable, Module, Req, UseGuards } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { PassportStrategy } from "@nestjs/passport";

class Strategy {
  constructor(..._args: unknown[]) {}
}

export type AuthenticationGuard = { readonly __authenticates?: true } & object;
export type Payload = { sub: string };
type Request = { user?: unknown; headers: Record<string, string | undefined> };

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, "jwt") {
  validate(): Payload {
    return { sub: "1" };
  }
}

@Injectable()
export class SessionGuard implements CanActivate, AuthenticationGuard {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    request.user = { sub: request.headers["x-user"] ?? "" };
    return true;
  }
}

@Controller("s")
export class S {
  @UseGuards(SessionGuard)
  @Get("me")
  me(@Req() request: Request) {
    return request.user;
  }
}

@Module({ controllers: [S], providers: [JwtStrategy] })
export class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
