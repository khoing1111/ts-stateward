// A filter on another controller, and a filter registered nowhere, do not catch an error of
// `PaymentsController`; a `TypeError` the project throws itself is kept.
import { ArgumentsHost, Catch, Controller, ExceptionFilter, Get, Module, Param, UseFilters } from "@nestjs/common";
import { QuotaError } from "./payments.js";

@Catch(QuotaError)
export class QuotaFilter implements ExceptionFilter {
  catch(_error: QuotaError, host: ArgumentsHost) {
    host.switchToHttp().getResponse<{ status(code: number): void }>().status(403);
  }
}

@Catch(TypeError)
export class UnusedTypeFilter implements ExceptionFilter {
  catch(_error: TypeError, host: ArgumentsHost) {
    host.switchToHttp().getResponse<{ status(code: number): void }>().status(400);
  }
}

@Controller("limits")
@UseFilters(QuotaFilter)
export class LimitsController {
  @Get("quota")
  quota() {
    throw new QuotaError("over quota");
  }

  @Get(":amount")
  check(@Param("amount") amount: string) {
    if (Number.isNaN(Number(amount))) throw new TypeError("amount is not a number");
    return amount;
  }
}

@Module({ controllers: [LimitsController] })
export class LimitsModule {}
