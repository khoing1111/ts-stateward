// Errors NestJS 12.5.1 answers with a status (probed in nest-probe/src/nest4-errors.ts): an
// `HttpException` subclass keeps its status, and a filter catches the class it names in `@Catch`
// and its subclasses, whether it is registered on the method, the controller, or globally.
import {
  ArgumentsHost,
  Catch,
  ConflictException,
  Controller,
  ExceptionFilter,
  Get,
  Injectable,
  Module,
  NotFoundException,
  UseFilters,
} from "@nestjs/common";
import { APP_FILTER, NestFactory } from "@nestjs/core";

export class CardDeclinedError extends Error {}
export class BillingError extends Error {}
export class ExpiredCardError extends BillingError {}
export class QuotaError extends Error {}
export class RateLimitedError extends Error {}
export class DuplicateOrderError extends ConflictException {}

type Reply = { status(code: number): { json(body: unknown): void } };

function send(host: ArgumentsHost, status: number): void {
  host.switchToHttp().getResponse<Reply>().status(status).json({ status });
}

@Catch(CardDeclinedError)
export class CardFilter implements ExceptionFilter {
  catch(_error: CardDeclinedError, host: ArgumentsHost) {
    send(host, 402);
  }
}

@Catch(BillingError)
export class BillingFilter implements ExceptionFilter {
  catch(_error: BillingError, host: ArgumentsHost) {
    send(host, 402);
  }
}

@Catch(QuotaError)
export class QuotaFilter implements ExceptionFilter {
  catch(_error: QuotaError, host: ArgumentsHost) {
    send(host, 403);
  }
}

@Catch(RateLimitedError)
export class RateFilter implements ExceptionFilter {
  catch(_error: RateLimitedError, host: ArgumentsHost) {
    send(host, 429);
  }
}

@Injectable()
export class OrdersService {
  find(id: string): string {
    if (id === "") throw new NotFoundException("no such order");
    return id;
  }

  place(id: string): string {
    if (id === "taken") throw new DuplicateOrderError("order exists");
    return id;
  }

  charge(id: string): string {
    if (id === "declined") throw new CardDeclinedError("declined");
    if (id === "expired") throw new ExpiredCardError("expired");
    return id;
  }
}

@Controller("orders")
@UseFilters(new BillingFilter())
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get("find")
  find() {
    return this.orders.find("");
  }

  @Get("place")
  place() {
    return this.orders.place("taken");
  }

  @Get("charge")
  @UseFilters(CardFilter)
  charge() {
    return this.orders.charge("declined");
  }

  @Get("quota")
  quota() {
    throw new QuotaError("over quota");
  }

  @Get("rate")
  rate() {
    throw new RateLimitedError("slow down");
  }

  @Get("total")
  total() {
    // `toFixed` throws a `RangeError` only for a digit count outside 0 to 100: a bug, for which
    // 500 is the answer.
    return (12.5).toFixed(2);
  }

  @Get("plain")
  plain() {
    throw new Error("plain");
  }
}

@Module({
  controllers: [OrdersController],
  providers: [OrdersService, { provide: APP_FILTER, useClass: RateFilter }],
})
export class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalFilters(new QuotaFilter());
  await app.listen(3000);
}
