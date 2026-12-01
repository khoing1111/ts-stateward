// Generated from the probe nest-probe/src/n39-input-matrix.ts (NestJS 12.5.1, class-validator
// 0.14.4), which sends `n: "abc"` to each route; `@IsInt()` rejects it, so 400 means
// `ValidationPipe` validated the value. Global pipe: validateCustomDecorators.
import { Body, Controller, Get, Param, Post, Query, createParamDecorator } from "@nestjs/common";
import type { ExecutionContext } from "@nestjs/common";
// An interface of a package, imported as a value import: the compiler writes `Object` for it.
import { ValidationPipeOptions } from "@nestjs/common";
import { IsInt } from "class-validator";

export class Dto {
  @IsInt() n!: number;
}
export class Other {
  @IsInt() m!: number;
}
export interface IDto {
  n: number;
}
export type TDto = { n: number };

/** A custom decorator that gives the request body. */
export const FromBody = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): unknown =>
    ctx.switchToHttp().getRequest<{ body: unknown }>().body,
);

@Controller()
export class MatrixController {
  // probe: 400, validated
  @Post("body/dto")
  body_dto(@Body() v: Dto): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("body/iface")
  body_iface(@Body() v: IDto): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("body/alias")
  body_alias(@Body() v: TDto): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("body/record")
  body_record(@Body() v: Record<string, unknown>): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("body/partial")
  body_partial(@Body() v: Partial<Dto>): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("body/union")
  body_union(@Body() v: Dto | Other): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("body/orUndefined")
  body_orUndefined(@Body() v: Dto | undefined): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("body/array")
  body_array(@Body() v: Dto[]): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("body/string")
  body_string(@Body() v: string): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("body/pkgIface")
  body_pkgIface(@Body() v: ValidationPipeOptions): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("body/any")
  body_any(@Body() v: any): object {
    return { got: typeof v };
  }

  // probe: 400, validated
  @Post("bodykey/dto")
  bodyKey_dto(@Body("k") v: Dto): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("bodykey/iface")
  bodyKey_iface(@Body("k") v: IDto): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("bodykey/alias")
  bodyKey_alias(@Body("k") v: TDto): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("bodykey/record")
  bodyKey_record(@Body("k") v: Record<string, unknown>): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("bodykey/partial")
  bodyKey_partial(@Body("k") v: Partial<Dto>): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("bodykey/union")
  bodyKey_union(@Body("k") v: Dto | Other): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("bodykey/orUndefined")
  bodyKey_orUndefined(@Body("k") v: Dto | undefined): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("bodykey/array")
  bodyKey_array(@Body("k") v: Dto[]): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("bodykey/string")
  bodyKey_string(@Body("k") v: string): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("bodykey/pkgIface")
  bodyKey_pkgIface(@Body("k") v: ValidationPipeOptions): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("bodykey/any")
  bodyKey_any(@Body("k") v: any): object {
    return { got: typeof v };
  }

  // probe: 400, validated
  @Get("query/dto")
  query_dto(@Query() v: Dto): object {
    return { got: typeof v };
  }

  // probe: 200, not validated
  @Get("query/iface")
  query_iface(@Query() v: IDto): object {
    return { got: typeof v };
  }

  // probe: 200, not validated
  @Get("query/alias")
  query_alias(@Query() v: TDto): object {
    return { got: typeof v };
  }

  // probe: 200, not validated
  @Get("query/record")
  query_record(@Query() v: Record<string, unknown>): object {
    return { got: typeof v };
  }

  // probe: 200, not validated
  @Get("query/partial")
  query_partial(@Query() v: Partial<Dto>): object {
    return { got: typeof v };
  }

  // probe: 200, not validated
  @Get("query/union")
  query_union(@Query() v: Dto | Other): object {
    return { got: typeof v };
  }

  // probe: 200, not validated
  @Get("query/orUndefined")
  query_orUndefined(@Query() v: Dto | undefined): object {
    return { got: typeof v };
  }

  // probe: 200, not validated
  @Get("query/array")
  query_array(@Query() v: Dto[]): object {
    return { got: typeof v };
  }

  // probe: 200, not validated
  @Get("query/string")
  query_string(@Query() v: string): object {
    return { got: typeof v };
  }

  // probe: 200, not validated
  @Get("query/pkgIface")
  query_pkgIface(@Query() v: ValidationPipeOptions): object {
    return { got: typeof v };
  }

  // probe: 200, not validated
  @Get("query/any")
  query_any(@Query() v: any): object {
    return { got: typeof v };
  }

  // probe: 400, validated
  @Get("param/dto/:n")
  param_dto(@Param() v: Dto): object {
    return { got: typeof v };
  }

  // probe: 200, not validated
  @Get("param/iface/:n")
  param_iface(@Param() v: IDto): object {
    return { got: typeof v };
  }

  // probe: 200, not validated
  @Get("param/alias/:n")
  param_alias(@Param() v: TDto): object {
    return { got: typeof v };
  }

  // probe: 200, not validated
  @Get("param/record/:n")
  param_record(@Param() v: Record<string, unknown>): object {
    return { got: typeof v };
  }

  // probe: 200, not validated
  @Get("param/partial/:n")
  param_partial(@Param() v: Partial<Dto>): object {
    return { got: typeof v };
  }

  // probe: 200, not validated
  @Get("param/union/:n")
  param_union(@Param() v: Dto | Other): object {
    return { got: typeof v };
  }

  // probe: 200, not validated
  @Get("param/orUndefined/:n")
  param_orUndefined(@Param() v: Dto | undefined): object {
    return { got: typeof v };
  }

  // probe: 200, not validated
  @Get("param/array/:n")
  param_array(@Param() v: Dto[]): object {
    return { got: typeof v };
  }

  // probe: 200, not validated
  @Get("param/string/:n")
  param_string(@Param() v: string): object {
    return { got: typeof v };
  }

  // probe: 200, not validated
  @Get("param/pkgIface/:n")
  param_pkgIface(@Param() v: ValidationPipeOptions): object {
    return { got: typeof v };
  }

  // probe: 200, not validated
  @Get("param/any/:n")
  param_any(@Param() v: any): object {
    return { got: typeof v };
  }

  // probe: 400, validated
  @Post("custom/dto")
  custom_dto(@FromBody() v: Dto): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("custom/iface")
  custom_iface(@FromBody() v: IDto): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("custom/alias")
  custom_alias(@FromBody() v: TDto): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("custom/record")
  custom_record(@FromBody() v: Record<string, unknown>): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("custom/partial")
  custom_partial(@FromBody() v: Partial<Dto>): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("custom/union")
  custom_union(@FromBody() v: Dto | Other): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("custom/orUndefined")
  custom_orUndefined(@FromBody() v: Dto | undefined): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("custom/array")
  custom_array(@FromBody() v: Dto[]): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("custom/string")
  custom_string(@FromBody() v: string): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("custom/pkgIface")
  custom_pkgIface(@FromBody() v: ValidationPipeOptions): object {
    return { got: typeof v };
  }

  // probe: 201, not validated
  @Post("custom/any")
  custom_any(@FromBody() v: any): object {
    return { got: typeof v };
  }
}
