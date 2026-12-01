// Probe: nest-probe/src/audit-beliefs.ts (NestJS 12.5.1, class-transformer 0.5.1): with
// `@Transform(({ obj, key }) => obj[key] === "true")` next to `@Type(() => Boolean)`,
// `?active=false` gave `false`: class-transformer runs the transform after the type's conversion.
import { Controller, Get, Module, Query, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Transform, Type } from "class-transformer";
import { IsBoolean } from "class-validator";

export class FilterDto {
  @Type(() => Boolean)
  @Transform(({ obj, key }: { obj: Record<string, unknown>; key: string }) => obj[key] === "true")
  @IsBoolean()
  active!: boolean;

  @Type(() => Boolean)
  @Transform(({ value }: { value: unknown }) => value)
  @IsBoolean()
  archived!: boolean;
}

@Controller("filter")
export class FilterController {
  @Get()
  list(@Query() query: FilterDto) {
    return query;
  }
}

@Module({ controllers: [FilterController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
  await app.listen(3000);
}
