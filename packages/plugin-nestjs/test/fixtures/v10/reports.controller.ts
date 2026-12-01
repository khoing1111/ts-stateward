import { Controller, Get, Query } from "@nestjs/common";

@Controller("reports")
export class ReportsController {
  @Get()
  list(@Query("page") page?: number) {
    return page;
  }
}
