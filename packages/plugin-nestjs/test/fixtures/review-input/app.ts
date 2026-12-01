import { Body, Controller, Module, Post, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { IsString } from "class-validator";
export class CreateDto { @IsString() status!: "draft" | "paid"; }
@Controller("o") export class C { @Post() create(@Body() body: CreateDto) { return body.status; } }
@Module({ controllers: [C] }) export class AppModule {}
export async function bootstrap() { const app = await NestFactory.create(AppModule); app.useGlobalPipes(new ValidationPipe({ whitelist: true })); await app.listen(3000); }
