import { Body, Controller, Get, Post, Query } from "@nestjs/common";
import { IsInt } from "class-validator";

export class CreateOrderDto {
  @IsInt()
  quantity!: number;
}

@Controller("orders")
export class OrdersController {
  @Post()
  create(@Body() dto: CreateOrderDto) {
    return dto;
  }

  @Get()
  list(@Query("page") page: number) {
    return page;
  }
}
