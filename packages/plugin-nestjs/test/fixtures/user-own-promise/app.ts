// A project's own `Promise` shadows the platform's: `Promise<Payload>` is not awaited to `Payload`,
// so what `validate()` returns is not the type the handler declares.
import { Controller, createParamDecorator, ExecutionContext, Get, Injectable, Module, UseGuards } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AuthGuard, PassportModule, PassportStrategy } from "@nestjs/passport";

class Strategy {
  constructor(..._args: unknown[]) {}
}

interface Promise<T> {
  held: T;
}

export type Payload = { sub: string };

@Injectable()
export class HeaderStrategy extends PassportStrategy(Strategy, "hdr") {
  validate(sub: string): Promise<Payload> {
    return { held: { sub } };
  }
}

type Request = { user?: unknown };

export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<Request>().user,
);

@Controller("q")
export class QController {
  @UseGuards(AuthGuard("hdr"))
  @Get("user")
  user(@CurrentUser() user: Payload) {
    return user;
  }
}

@Module({
  imports: [PassportModule],
  providers: [HeaderStrategy],
  controllers: [QController],
})
export class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
