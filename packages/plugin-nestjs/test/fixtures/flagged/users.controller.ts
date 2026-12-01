import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { CreateUserBody, Inner, PageDto, TenantDto, UploadDto, UserAlias } from "./dto.js";
import { Tenant } from "./tenant.js";

@Controller("users")
export class UsersController {
  @Get(":id")
  find(@Param("id") id: number) {
    return id + 1;
  }

  @Get()
  list(@Query("page") page?: number) {
    return page;
  }

  @Get("flags")
  flags(@Query("active") active: boolean) {
    return active;
  }

  @Get("items/:userId")
  item(@Param("id") id: string) {
    return id;
  }

  @Post("iface")
  createFromInterface(@Body() body: CreateUserBody) {
    return body;
  }

  @Post("alias")
  createFromAlias(@Body() body: UserAlias) {
    return body;
  }

  @Post("union")
  createFromUnion(@Body() body: Inner | TenantDto) {
    return body;
  }

  @Post("object")
  createFromObjectType(@Body() body: { name: string }) {
    return body;
  }

  @Post("array")
  createMany(@Body() items: Inner[]) {
    return items;
  }

  @Post("age")
  setAge(@Body("age") age: number) {
    return age;
  }

  @Post("keyed")
  createKeyed(@Body("user") user: CreateUserBody) {
    return user;
  }

  @Post("tenant")
  tenant(@Tenant() tenant: TenantDto) {
    return tenant;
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
}
