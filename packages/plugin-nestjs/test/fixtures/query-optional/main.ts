// Probe: nest-probe/src/audit-beliefs.ts (NestJS 12.5.1): `@IsOptional() @IsInt() page?: number`
// in a query DTO without conversion: `GET /page` gave 200 and `GET /page?page=2` gave 400.
import { Controller, Get, Module, Query, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { IsInt, IsOptional } from "class-validator";

export class PageDto {
  @IsOptional()
  @IsInt()
  page?: number;

  @IsInt()
  size!: number;
}

@Controller("page")
export class PageController {
  @Get()
  list(@Query() query: PageDto) {
    return query;
  }
}

@Module({ controllers: [PageController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
  await app.listen(3000);
}
