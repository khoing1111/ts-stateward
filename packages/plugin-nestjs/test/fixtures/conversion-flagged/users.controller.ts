// Probes run on a Nest 12.5.1 app (`slice2.ts` P11, `slice2b.ts`, `slice2c.ts`), under
// `transform` with implicit conversion.
import { Body, Controller, Get, Patch, Query } from "@nestjs/common";
import { Transform, Type } from "class-transformer";
import { IsBoolean, IsInt, IsOptional } from "class-validator";

export class ListUsersDto {
  // P11: `?active=false` → `true`.
  @IsBoolean()
  active!: boolean;

  // P11: `?page=` → `0`.
  @IsOptional()
  @IsInt()
  page?: number;

  // slice2b.ts: implicit conversion runs first, so `value` is already `true`.
  @Transform(({ value }) => (value === "true" ? true : value === "false" ? false : value))
  @IsBoolean()
  archived!: boolean;
}

export class UpdateUserDto {
  // P11: a JSON body `{ "admin": "false" }` → `true`.
  @Type(() => Boolean)
  @IsBoolean()
  admin!: boolean;
}

@Controller("users")
export class UsersController {
  @Get()
  list(@Query() query: ListUsersDto) {
    return query;
  }

  @Patch()
  update(@Body() body: UpdateUserDto) {
    return body;
  }
}
