// What NestJS 12.5.1 answers for each of these is probed in nest-probe/src/nest4-errors.ts: an
// error that is not an `HttpException` and that no filter catches gets 500.
import { Body, Controller, Get, Injectable, Module, Param, Post } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { capture } from "payment-gateway";

export class CardDeclinedError extends Error {}
export class RefundFailedError extends Error {}
export class QuotaError extends Error {}

@Injectable()
export class PaymentsService {
  charge(amount: number): string {
    if (amount > 1000) throw new CardDeclinedError("card declined");
    return "paid";
  }

  async refund(id: string): Promise<string> {
    await Promise.resolve();
    if (id === "") throw new RefundFailedError("refund failed");
    return id;
  }

  async capture(id: string): Promise<string> {
    await capture(id);
    return id;
  }
}

@Controller("payments")
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post()
  pay(@Body("amount") amount: number) {
    return this.paymentsService.charge(amount);
  }

  @Post(":id/refund")
  async refund(@Param("id") id: string) {
    return this.paymentsService.refund(id);
  }

  @Post(":id/capture")
  capture(@Param("id") id: string) {
    return this.paymentsService.capture(id);
  }

  @Get("quota")
  quota() {
    throw new QuotaError("over quota");
  }
}

@Module({ controllers: [PaymentsController], providers: [PaymentsService] })
export class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
