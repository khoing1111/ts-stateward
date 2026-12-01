// `PassportModule.register({ property })` changes the request key Passport writes. Probe:
// nest5-guarantees.ts P2 (NestJS 12.5.1, @nestjs/passport 12.0.2): with `property: "principal"`,
// `request.user` is `undefined` and `request.principal` holds what `validate()` returns.
import { Controller, createParamDecorator, ExecutionContext, Get, Injectable, Module, UseGuards } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AuthGuard, PassportModule, PassportStrategy } from "@nestjs/passport";

class Strategy {
  constructor(..._args: unknown[]) {}
}

export type Payload = { sub: string };

@Injectable()
export class HeaderStrategy extends PassportStrategy(Strategy, "hdr") {
  validate(sub: string): Payload {
    return { sub };
  }
}

type Request = { user?: unknown; principal?: unknown };

export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<Request>().user,
);
export const Principal = createParamDecorator(
  (_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<Request>().principal,
);

@Controller("q")
export class QController {
  @UseGuards(AuthGuard("hdr"))
  @Get("user")
  user(@CurrentUser() user: Payload) {
    return user;
  }

  @UseGuards(AuthGuard("hdr"))
  @Get("principal")
  principal(@Principal() principal: Payload) {
    return principal;
  }
}

@Module({
  imports: [PassportModule.register({ property: "principal" })],
  providers: [HeaderStrategy],
  controllers: [QController],
})
export class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
