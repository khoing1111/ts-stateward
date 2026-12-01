/**
 * A rule a release made off by default because too few of its findings were right on real
 * projects (`RuleInfo.offByDefault`). Its page and the config notice give the same figure, from
 * here.
 */
import type { OffByDefault } from "./types.js";

/** The share of its findings a rule needs right on real projects to be on by default. */
export const ON_BY_DEFAULT_SHARE = 86;

/** The share of the findings checked that were right, in whole percent. */
function rightShare(off: OffByDefault): number {
  return Math.round((off.right / off.checked) * 100);
}

/** The sentence of the rule's page that says why it is off by default. */
export function offByDefaultText(off: OffByDefault): string {
  return `It is off by default because ${String(rightShare(off))}% of its findings on real projects were right (${String(off.right)} of ${String(off.checked)} checked), under the ${String(ON_BY_DEFAULT_SHARE)}% a rule needs to be on by default.`;
}

/** The notice for a config that turns the rule on in `rules`. */
export function offByDefaultNotice(ruleId: string, off: OffByDefault): string {
  return `\`${ruleId}\` is off by default since ${off.since} (right ${String(rightShare(off))}% of the time on real projects); your config turns it on`;
}
