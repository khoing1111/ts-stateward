import { decode } from "./decode.js";

export class LibError extends Error {}

export function load(text) {
  const value = decode(text);
  if (value === null) throw new LibError("empty");
  return value;
}

export function loadStrict(text) {
  decode(text);
  throw new LibError("strict");
}

export function each(fn) {
  fn();
}
