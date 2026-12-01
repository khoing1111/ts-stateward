// A project interface named like Nest's: a pipe that implements it is not read as Nest's.
export interface PipeTransform<T, R> {
  transform(value: T): R;
}

export class ToNumber implements PipeTransform<string, number> {
  transform(value: string) {
    return Number(value);
  }
}
