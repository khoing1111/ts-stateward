// Probe `slice2e.ts` (NestJS 12.5.1): with implicit conversion and no `transform`,
// `?page=3` passes `@IsInt()` (200, and under `whitelist` the handler gets the number 3).
import { Controller, Get, Query } from "@nestjs/common";
import { IsInt } from "class-validator";

export class ReportsQueryDto {
  @IsInt()
  page!: number;
}

@Controller("reports")
export class ReportsController {
  @Get()
  list(@Query() query: ReportsQueryDto) {
    return query.page;
  }
}
