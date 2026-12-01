import { Controller, Get, Module, UseFilters, UseGuards } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { JwtGuard, PaymentError } from "@acme/nest-kit";
// The filter is exported only from this module of the package, not from its root.
import { AxiosErrorExceptionFilter } from "@acme/nest-kit/lib/catch/axios-error.catch";

@Controller("payments")
@UseGuards(JwtGuard)
@UseFilters(AxiosErrorExceptionFilter)
export class PaymentsController {
  @Get("charge")
  charge(): string {
    throw new PaymentError("declined");
  }
}

@Module({ controllers: [PaymentsController] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
