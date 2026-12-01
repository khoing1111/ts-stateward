import {
  Controller,
  DefaultValuePipe,
  Get,
  Injectable,
  Param,
  ParseArrayPipe,
  ParseIntPipe,
  ParseUUIDPipe,
  PipeTransform,
  Query,
} from "@nestjs/common";

/** A brand: the value is a string the pipe checked. */
export type Uuid = string & { readonly __brand: "Uuid" };

@Injectable()
export class ToDatePipe implements PipeTransform<string, Date> {
  transform(value: string): Date {
    return new Date(value);
  }
}

@Injectable()
export class LoadCountPipe implements PipeTransform<string, Promise<number>> {
  async transform(value: string): Promise<number> {
    return Number(value);
  }
}

@Controller("items")
export class ItemsController {
  // `ParseIntPipe` gives a number: the declared `string` does not take it.
  @Get(":id")
  find(@Param("id", ParseIntPipe) id: string) {
    return id;
  }

  @Get("number/:id")
  findNumber(@Param("id", ParseIntPipe) id: number) {
    return id;
  }

  // A brand of what the pipe gives: it adds no runtime value.
  @Get("uuid/:id")
  findUuid(@Param("id", ParseUUIDPipe) id: Uuid) {
    return id;
  }

  @Get("day/:day")
  day(@Param("day", ToDatePipe) day: string) {
    return day;
  }

  @Get("date/:day")
  date(@Param("day", ToDatePipe) day: Date) {
    return day;
  }

  // An async `transform`: Nest awaits it, so the handler gets a number.
  @Get("count/:count")
  count(@Param("count", LoadCountPipe) count: number) {
    return count;
  }

  // `optional: true` lets a missing value through: `number | undefined`.
  @Get()
  list(
    @Query("page", new ParseIntPipe({ optional: true })) page: number | undefined,
    @Query("size", new ParseIntPipe({ optional: true })) size: number,
    @Query("ids", new ParseArrayPipe({ items: Number })) ids: number[],
    @Query("tags", new ParseArrayPipe()) tags: string,
    @Query("limit", new DefaultValuePipe(10), ParseIntPipe) limit: number,
  ) {
    return { page, size, ids, tags, limit };
  }
}
