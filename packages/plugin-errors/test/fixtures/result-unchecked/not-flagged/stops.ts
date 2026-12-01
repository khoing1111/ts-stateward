import { saveUser, toast } from "./api.js";

type SafeParse<T> = { success: true; data: T } | { success: false; error: { message: string } };
declare const schema: { safeParse(input: unknown): SafeParse<{ name: string }> };
type Issues = { addIssue(issue: { message: string }): void };

// R108 #7, the twins: the check stops, or the success path is an `else`.
export async function renameAndSay(name: string): Promise<void> {
  const r = await saveUser(name);
  if (!r.ok) {
    toast.error("Could not save");
    return;
  }
  toast.success("Saved");
}

export function parseName(input: unknown, issues: Issues): void {
  const parsed = schema.safeParse(input);
  if (!parsed.success) issues.addIssue({ message: parsed.error.message });
  else issues.addIssue({ message: "checked" });
}
