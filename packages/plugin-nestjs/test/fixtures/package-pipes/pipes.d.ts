// Pipe classes from a package: judged by the output their types declare, never by their code.
declare module "@acme/pipes" {
  import type { PipeTransform } from "@nestjs/common";
  export type Day = { day: number };
  export class ToCountPipe implements PipeTransform<string, number> {
    transform(value: string): number;
  }
  export class ToDayPipe<ReturnType = Day> implements PipeTransform<string, ReturnType> {
    transform(value: string): ReturnType;
  }
  export class LoosePipe implements PipeTransform<string, any> {
    transform(value: string): any;
  }
  export class OpenPipe<T> implements PipeTransform<string, T> {
    transform(value: string): T;
  }
}
