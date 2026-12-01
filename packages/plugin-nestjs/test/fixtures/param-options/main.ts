// A parameter decorator's options object (NestJS 12) and a key held in a `const` or an enum.
import { Controller, Get, Module, Param, ParseIntPipe, Query, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

type QueryOptions = Extract<Parameters<typeof Query>, [string, object]>[1];
declare const pageSchema: NonNullable<QueryOptions["schema"]>;

const ID = "id";

enum Keys {
  Page = "page",
}

@Controller("items")
export class ItemsController {
  @Get(":id")
  find(@Param("id", { pipes: [ParseIntPipe] }) id: number) {
    return id;
  }

  @Get("by/:id")
  byKey(@Param(ID) id: number) {
    return id;
  }

  @Get()
  list(@Query(Keys.Page) page: number, @Query("size", { schema: pageSchema }) size: number) {
    return [page, size];
  }
}

@Module({ controllers: [ItemsController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe());
  await app.listen(3000);
}
