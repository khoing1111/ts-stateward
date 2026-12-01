import { saveUser, toast } from "./api.js";

// Stub of zod's `safeParse` result: `success: true | false` tells the members apart.
type SafeParse<T> = { success: true; data: T } | { success: false; error: { message: string } };
declare const schema: { safeParse(input: unknown): SafeParse<{ name: string }> };
type Issues = { addIssue(issue: { message: string }): void };

// insight-service re-test (R108, #7): the code goes on after the failure without reading the
// value, and is reported as before R107.
export async function renameAndSay(name: string): Promise<void> {
  const r = await saveUser(name);
  if (!r.ok) toast.error("Could not save");
  toast.success("Saved");
}

export function parseName(input: unknown, issues: Issues): void {
  const parsed = schema.safeParse(input);
  if (!parsed.success) issues.addIssue({ message: parsed.error.message });
  issues.addIssue({ message: "checked" });
}
