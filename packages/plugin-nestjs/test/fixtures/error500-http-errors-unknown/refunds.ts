// `http-errors` is written to node_modules by the test: an error of it has its status on NestJS 8
// to 12, and the project's NestJS version is not known.
import { Controller, Get, Injectable, Module } from "@nestjs/common";
import { NotFound } from "http-errors";

@Injectable()
export class RefundsService {
  refund(id: string): string {
    if (id === "") throw new NotFound("no refund");
    return id;
  }
}

@Controller("refunds")
export class RefundsController {
  constructor(private readonly refunds: RefundsService) {}

  @Get()
  find(): string {
    return this.refunds.refund("r1");
  }
}

@Module({ controllers: [RefundsController], providers: [RefundsService] })
export class AppModule {}
