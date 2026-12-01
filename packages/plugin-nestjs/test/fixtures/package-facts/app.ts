import { CanActivate, Controller, ExecutionContext, Get, Injectable, Module, UseFilters, UseGuards } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AxiosErrorExceptionFilter, JwtGuard, PaymentError } from "@acme/nest-kit";

export class LedgerError extends Error {}

type AuthenticationGuard = { readonly __authenticates?: true } & object;

// The project states this guard: so the rule reads the project, and `JwtGuard` is asked about.
@Injectable()
export class SessionGuard implements CanActivate, AuthenticationGuard {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ user?: unknown }>();
    request.user = { session: true };
    return true;
  }
}

@Controller("status")
@UseGuards(SessionGuard)
export class StatusController {
  @Get()
  status(): string {
    return "ok";
  }
}

@Controller("payments")
@UseGuards(JwtGuard)
@UseFilters(AxiosErrorExceptionFilter)
export class PaymentsController {
  @Get("charge")
  charge(): string {
    throw new PaymentError("declined");
  }

  @Get("ledger")
  ledger(): string {
    throw new LedgerError("closed");
  }
}

@Module({ controllers: [PaymentsController, StatusController] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
