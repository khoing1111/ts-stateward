import { Controller, Get, Param, ValidationPipe } from "@nestjs/common";
import { LoosePipe, OpenPipe, ToCountPipe, ToDayPipe } from "@acme/pipes";
import type { Day } from "@acme/pipes";

// A factory whose `return`s build the same class with different options: not checked.
function strictPipe(strict: boolean) {
  if (strict) return new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true });
  return new ValidationPipe({ whitelist: true });
}

// The same options on every branch: read as that pipe.
function samePipe(strict: boolean) {
  if (strict) return new ToDayPipe<number>();
  return new ToDayPipe<number>();
}

@Controller("events")
export class EventsController {
  // A concrete output: `number`, declared as `string`.
  @Get("count/:count")
  count(@Param("count", ToCountPipe) count: string) {
    return count;
  }

  // A defaulted type parameter: the default, `Day`.
  @Get("day/:day")
  day(@Param("day", ToDayPipe) day: Day) {
    return day;
  }

  // The type argument written: `number`, declared as `string`.
  @Get("number/:day")
  number(@Param("day", new ToDayPipe<number>()) day: string) {
    return day;
  }

  // `any`: not checked.
  @Get("loose/:id")
  loose(@Param("id", LoosePipe) id: string) {
    return id;
  }

  // A type parameter with no default: not checked.
  @Get("open/:id")
  open(@Param("id", new OpenPipe()) id: string) {
    return id;
  }

  @Get("strict/:id")
  strict(@Param("id", strictPipe(true)) id: string) {
    return id;
  }

  @Get("same/:day")
  same(@Param("day", samePipe(true)) day: number) {
    return day;
  }
}
