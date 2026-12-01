import { Controller, Get, Param, ParseIntPipe, Query } from "@nestjs/common";
import type { PipeTransform } from "@nestjs/common";
import { TimezoneValidator } from "@acme/timezone";

declare function pickPipe(): PipeTransform;

export class LooseIdPipe implements PipeTransform {
  transform(value: unknown) {
    return value;
  }
}

// Factories of the project: each call is read as the `new` it returns.
const zonePipe = () => new TimezoneValidator();

function loosePipe() {
  return new LooseIdPipe();
}

const countPipe = (status: number) => new ParseIntPipe({ errorHttpStatusCode: status });

@Controller("notes")
export class NotesController {
  @Get(":id")
  find(@Param("id") id: number) {
    return id;
  }

  @Get("loose/:id")
  loose(@Param("id", LooseIdPipe) id: number) {
    return id;
  }

  @Get("since/:days")
  since(@Param("days", new TimezoneValidator()) days: number, @Query("tz") tz: string) {
    return { days, tz };
  }

  @Get("zone/:id")
  zone(@Param("id", ParseIntPipe) id: number, @Query("zone", zonePipe()) zone: string) {
    return { id, zone };
  }

  @Get("made/:id")
  made(@Param("id", loosePipe()) id: number) {
    return id;
  }

  @Get("count/:count")
  count(@Param("count", countPipe(400)) count: number) {
    return count;
  }

  // The twin: a pipe given by a call is neither a pipe class nor `new` with one.
  @Get("picked/:id")
  picked(@Param("id", pickPipe()) id: number) {
    return id;
  }
}
