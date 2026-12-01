import { Body, Controller, Post } from "@nestjs/common";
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
}
