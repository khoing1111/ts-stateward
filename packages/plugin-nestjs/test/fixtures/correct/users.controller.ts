import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  Param,
  ParseArrayPipe,
  ParseBoolPipe,
  ParseIntPipe,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { CreateUserDto, Inner, PageDto, UploadDto } from "./dto.js";

@Controller("users")
export class UsersController {
  @Get(":id")
  find(@Param("id", ParseIntPipe) id: number) {
    return id + 1;
  }

  @Get()
  list(@Query("page", new ParseIntPipe({ optional: true })) page?: number) {
    return page;
  }

  @Get("limit")
  limit(@Query("limit", new DefaultValuePipe(20), ParseIntPipe) limit: number) {
    return limit;
  }

  @Get("flags")
  flags(@Query("active", ParseBoolPipe) active: boolean) {
    return active;
  }

  @Get("items/:userId")
  item(@Param("userId") userId: string, @Query("q") q?: string) {
    return [userId, q];
  }

  @Post()
  create(@Body() body: CreateUserDto) {
    return body;
  }

  // nestjs-realworld-example-app src/user/user.controller.ts:33, `@Body('user') userData:
  // CreateUserDto`: `ValidationPipe` validates the key's value against the class.
  @Post("keyed")
  createKeyed(@Body("user") user: CreateUserDto) {
    return user;
  }

  @Post("array")
  createMany(@Body(new ParseArrayPipe({ items: Inner })) items: Inner[]) {
    return items;
  }

  @Get("page")
  page(@Query() query: PageDto) {
    return query;
  }

  @Post("upload")
  @UseInterceptors(FileInterceptor("file"))
  upload(@UploadedFile() file: unknown, @Body() body: UploadDto) {
    return { file, body };
  }

  // `unknown` takes any value: the handler checks it itself.
  @Post("raw")
  raw(@Body("message") message: unknown, @Body() payload: unknown) {
    return [message, payload];
  }
}
