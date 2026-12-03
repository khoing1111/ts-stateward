import type { I, J } from "./types.js";

export function probeEither(probeValue: I | J | null | undefined): void {
  void probeValue;
}

export declare const probeIndex: Record<string, I | J>;
