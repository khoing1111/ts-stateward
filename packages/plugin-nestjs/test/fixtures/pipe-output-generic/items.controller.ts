import { Controller, Get, Injectable, Param, PipeTransform, Query } from "@nestjs/common";

@Injectable()
export class SplitPipe<T> implements PipeTransform<string, T[]> {
  transform(value: string): T[] {
    return value.split(",").map((part) => JSON.parse(part));
  }
}

@Injectable()
export class LoadPipe<T = number> implements PipeTransform<string, Promise<T>> {
  async transform(value: string): Promise<T> {
    return JSON.parse(value);
  }
}

@Injectable()
export class SamePipe implements PipeTransform {
  transform<T>(value: T): T {
    return value;
  }
}

@Controller("items")
export class ItemsController {
  // Each output still holds a type parameter: what the handler gets is not known from the types.
  @Get()
  list(
    @Query("ids", new SplitPipe<string>()) ids: string[],
    @Query("n", LoadPipe) n: number,
    @Query("q", SamePipe) q: string,
  ) {
    return { ids, n, q };
  }
}
