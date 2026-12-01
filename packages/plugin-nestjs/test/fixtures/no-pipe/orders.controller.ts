import { Body, Controller, Get, Post, Put, Query, UsePipes } from "@nestjs/common";
import type { PipeTransform } from "@nestjs/common";
import { IsInt, IsString } from "class-validator";

export class CreateOrderDto {
  @IsInt()
  quantity!: number;
}

export class SearchOrdersDto {
  @IsString()
  q!: string;
}

// nestjs-realworld-example-app src/shared/pipes/validation.pipe.ts: the project's own pipe,
// applied with `@UsePipes` (src/user/user.controller.ts:31).
export class OwnValidationPipe implements PipeTransform {
  transform(value: unknown): unknown {
    return value;
  }
}

@Controller("orders")
export class OrdersController {
  @Post()
  create(@Body() dto: CreateOrderDto) {
    return dto;
  }

  @Put()
  @UsePipes(new OwnValidationPipe())
  replace(@Body() dto: CreateOrderDto) {
    return dto;
  }

  @Get()
  search(@Query() query: SearchOrdersDto) {
    return query;
  }
}
