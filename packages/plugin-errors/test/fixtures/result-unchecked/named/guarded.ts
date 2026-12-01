import { saveUser } from "./api.js";
import type { Result } from "./api.js";

declare function isOk<T, E>(result: Result<T, E>): result is { ok: true; value: T };

// A guard called with the result: what it tests is read from `successNames`.
export async function guarded(name: string, setOpen: (open: boolean) => void): Promise<void> {
  const saved = await saveUser(name);
  if (!isOk(saved)) return;
  setOpen(false);
}
