// The twins of conversion-flagged: probes slice2b.ts and slice2c.ts show each conversion reads
// the request's value (`obj[key]`), so `?active=false` → `false` and `?page=` → `undefined`.
import { Body, Controller, Get, Patch, Query } from "@nestjs/common";
import { Transform, Type } from "class-transformer";
import { IsBoolean, IsInt, IsOptional, IsString } from "class-validator";

export class ListUsersDto {
  @Transform(({ obj, key }) => (obj[key] === "true" ? true : obj[key] === "false" ? false : obj[key]))
  @IsBoolean()
  active!: boolean;

  @IsOptional()
  @Transform(({ obj, key }) => (obj[key] === "" ? undefined : Number(obj[key])))
  @IsInt()
  page?: number;

  // `@Type(() => Number)` is not reported (it also turns `""` into `0`: see the rule page).
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  limit?: number;

  @IsString()
  q!: string;
}

export class UpdateUserDto {
  // A JSON body: a number is not converted from an empty string here.
  @IsInt()
  age!: number;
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
