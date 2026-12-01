export class DeclaredError extends Error {}
// The source throws `RangeError` on every path; the declaration's `DeclaredError` is possible.
export function parse(text) {
  throw new RangeError(text);
}
export async function fetchIt() {
  throw new DeclaredError("no");
}
