import { Controller, Get, Param, ParseIntPipe, Query } from "@nestjs/common";

@Controller("items")
export class ItemsController {
  @Get(":id")
  find(@Param("id") id: number) {
    return id;
  }

  @Get()
  list(@Query("u") u: number | undefined, @Query("flag") flag: boolean, @Query("name") name: string) {
    return [u, flag, name];
  }

  @Get("parsed/:id")
  parsed(@Param("id", ParseIntPipe) id: number) {
    return id;
  }
}
