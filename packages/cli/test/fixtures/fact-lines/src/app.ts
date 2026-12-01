import { load } from "kit";

/** @throws {RangeError} when the text is empty */
export function read(text: string): string {
  if (text === "") throw new RangeError("empty");
  return load(text);
}
