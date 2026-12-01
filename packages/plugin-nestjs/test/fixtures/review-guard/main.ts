import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { C } from "./c.js";
@Module({ controllers: [C] }) export class AppModule {}
export async function bootstrap() { const app = await NestFactory.create(AppModule); await app.listen(3000); }
