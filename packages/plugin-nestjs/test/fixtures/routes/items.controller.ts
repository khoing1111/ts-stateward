import { Body, Controller, Get, Param, ParseIntPipe, Post, Query } from "@nestjs/common";
import { IsString } from "class-validator";

export class CreateItemDto {
  @IsString()
  name!: string;

  @IsString()
  status!: "draft" | "paid";
}

@Controller("items")
export class ItemsController {
  @Get(":id")
  find(@Param("id") id: number) {
    return id;
  }

  @Get()
  list(@Query("page", ParseIntPipe) page: number, @Query("flag") flag: boolean) {
    return [page, flag];
  }

  @Post()
  create(@Body() body: CreateItemDto) {
    return body;
  }
}
