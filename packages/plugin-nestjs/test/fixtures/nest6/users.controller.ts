// NestJS 6: the docs stateward cites start at NestJS 7, so nothing they state is assumed here.
import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";

interface CreateUserBody {
  name: string;
}

@Controller("users")
export class UsersController {
  @Get(":id")
  find(@Param("id") id: number) {
    return id;
  }

  @Get("other/:id")
  other(@Param("other") other: string) {
    return other;
  }

  @Get("page/:page")
  page(@Param("page", ParseIntPipe) page: number) {
    return page;
  }

  @Post("avatar")
  @UseInterceptors(FileInterceptor("file"))
  avatar(@Body() form: CreateUserBody) {
    return form.name;
  }

  @Post()
  create(@Body() body: CreateUserBody) {
    return body.name;
  }
}
