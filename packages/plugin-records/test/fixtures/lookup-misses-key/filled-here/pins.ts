type StepKey = "draft" | "review" | "done";
type Step = { key: StepKey; label: string; owner: string };
type Pin = { steps: Step[] };

// insight-service (batch 1, #6): `steps` is filled from `pin.steps`, and the entry for `KEY` is
// read back. It exists when `pin.steps` has that step, which the types do not say.
const KEY = "review";

export function reviewStep(pin: Pin): Step {
  const steps: Record<string, Step> = {};
  for (const step of pin.steps) {
    steps[step.key] = step;
  }
  return { ...steps[KEY], owner: "me" };
}

// The same read on a table built elsewhere keeps the usual hint.
export function reviewOf(steps: Record<string, Step>): Step {
  return { ...steps[KEY], owner: "me" };
}
