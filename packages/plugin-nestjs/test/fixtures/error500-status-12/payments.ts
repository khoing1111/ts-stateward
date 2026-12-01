// Probe: nest-probe/src/audit-errors-status.ts: `StatusError` gave 402 on NestJS 11.1.18 and 500
// on 12.5.1; a plain `Error` gave 500 on both.
import { Controller, Get, Injectable, Module } from "@nestjs/common";

export class StatusError extends Error {
  statusCode = 402;
}

export class DeclinedError extends StatusError {}

@Injectable()
export class PaymentsService {
  charge(amount: number): string {
    if (amount > 100) throw new DeclinedError("declined");
    if (amount < 0) throw new Error("negative");
    return "paid";
  }
}

@Controller("payments")
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  pay(): string {
    return this.payments.charge(1000);
  }
}

@Module({ controllers: [PaymentsController], providers: [PaymentsService] })
export class AppModule {}
