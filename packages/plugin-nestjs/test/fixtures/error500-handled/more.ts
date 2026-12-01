// More errors that never become a 500: caught and rethrown as an `HttpException`, a rejection
// mapped in `.catch()`, a subclass of a subclass of an `HttpException`, an error a `@Catch(Error)`
// filter catches, and a `throw` no value reaches (an exhaustive switch's `default`, the end of an
// `if` chain that returns for every value).
import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  Controller,
  ExceptionFilter,
  Get,
  GoneException,
  Injectable,
  Module,
  UnprocessableEntityException,
  UseFilters,
} from "@nestjs/common";

export class DeclinedError extends Error {}
export class RefundError extends Error {}
export class LegacyError extends Error {}
export class ArchivedOrderError extends GoneException {}
export class PurgedOrderError extends ArchivedOrderError {}

export type Plan = "free" | "team";
export enum Region {
  Eu = "eu",
  Us = "us",
}

@Catch(Error)
export class ErrorFilter implements ExceptionFilter {
  catch(_error: Error, host: ArgumentsHost) {
    host.switchToHttp().getResponse<{ status(code: number): void }>().status(400);
  }
}

@Injectable()
export class BillingService {
  charge(id: string): string {
    if (id === "") throw new DeclinedError("declined");
    return id;
  }

  pay(id: string): string {
    try {
      return this.charge(id);
    } catch {
      throw new UnprocessableEntityException("declined");
    }
  }

  async refund(id: string): Promise<string> {
    await Promise.resolve();
    if (id === "") throw new RefundError("refund failed");
    return id;
  }

  purge(id: string): string {
    if (id === "") throw new PurgedOrderError("purged");
    return id;
  }

  legacy(): string {
    throw new LegacyError("legacy");
  }

  limit(plan: Plan): number {
    switch (plan) {
      case "free":
        return 1;
      case "team":
        return 10;
      default:
        throw new Error("unknown plan");
    }
  }

  host(region: Region): string {
    if (region === Region.Eu) return "eu.example.com";
    if (region === Region.Us) return "us.example.com";
    throw new Error(`unknown region ${String(region)}`);
  }
}

@Controller("billing")
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get("pay")
  pay() {
    return this.billing.pay("");
  }

  @Get("refund")
  refund() {
    return this.billing.refund("").catch(() => {
      throw new BadRequestException("refund failed");
    });
  }

  @Get("purge")
  purge() {
    return this.billing.purge("");
  }

  @Get("legacy")
  @UseFilters(ErrorFilter)
  legacy() {
    return this.billing.legacy();
  }

  @Get("limit")
  limit() {
    return this.billing.limit("free");
  }

  @Get("host")
  host() {
    return this.billing.host(Region.Eu);
  }
}

@Module({ controllers: [BillingController], providers: [BillingService] })
export class BillingModule {}
