import type { I, J } from "./types.js";

export function kindOf(tagged: I | J): string {
  return tagged.kind;
}
