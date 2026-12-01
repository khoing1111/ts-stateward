// A filter with `@Catch()` catches every error (probed in nest-probe/src/nest4-errors.ts), so it
// decides the status of each route itself.
import { ArgumentsHost, Catch, Controller, ExceptionFilter, Get, Module } from "@nestjs/common";
import { APP_FILTER, NestFactory } from "@nestjs/core";

export class CardDeclinedError extends Error {}

type Reply = { status(code: number): { json(body: unknown): void } };

@Catch()
export class AllFilter implements ExceptionFilter {
  catch(_error: unknown, host: ArgumentsHost) {
    host.switchToHttp().getResponse<Reply>().status(400).json({ status: 400 });
  }
}

@Controller("cards")
export class CardsController {
  @Get()
  charge() {
    throw new CardDeclinedError("declined");
  }
}

@Module({ controllers: [CardsController], providers: [{ provide: APP_FILTER, useClass: AllFilter }] })
export class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
