import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, UsePipes, ValidationPipe } from "@nestjs/common";
import { IsInt, IsString } from "class-validator";

export class CreateOrderDto {
  @IsInt()
  quantity!: number;
}

export class SearchDto {
  @IsString()
  q!: string;
}

@Controller("orders")
export class OrdersController {
  @Post()
  create(@Body() dto: CreateOrderDto) {
    return dto;
  }

  @Get()
  search(@Query() query: SearchDto) {
    return query;
  }

  // No DTO: nothing to whitelist.
  @Get(":id")
  find(@Param("id", ParseIntPipe) id: number) {
    return id;
  }
}

// A pipe with `whitelist` on the controller covers its routes.
@Controller("strict")
@UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
export class StrictController {
  @Post()
  create(@Body() dto: CreateOrderDto) {
    return dto;
  }
}
