import { Controller, Delete, Get, Module, NotFoundException, Param } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

const E = NotFoundException;

@Controller("items")
export class ItemsController {
  @Delete(":id")
  remove(@Param("id") id: string) {
    if (id === "") throw new E();
    return { id };
  }

  @Get(":id")
  find(@Param("id") id: string) {
    if (id === "") throw new E();
    return { id };
  }
}

@Module({ controllers: [ItemsController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
