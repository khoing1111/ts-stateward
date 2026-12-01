import {
  FACT_CHOICES,
  applyConfigEdit,
  factChoiceTitle,
  factLineEdit,
  neededSides,
} from "@stateward/core/internal";
import type { FactChoice, FactNeed, FactSide, Finding } from "@stateward/core/internal";
import type { Ask } from "./init-prompt.js";

/**
 * The `facts` lines the "not checked" findings of a check need (`Finding.needs`), one per call,
 * with the findings each would decide: what `check --fix` offers on a terminal and
 * `stateward coverage --facts` lists.
 */
export type NeededLine = {
  readonly need: FactNeed;
  /** How many findings name the call. */
  readonly findings: number;
};

const SIDES: readonly FactSide[] = ["throws", "rejects"];

function keyOf(need: Pick<FactNeed, "module" | "name">): string {
  return `${need.module}\u0000${need.name}`;
}

/** Each call the findings need a line for, once, with both sides any of them needs. */
export function neededLines(findings: readonly Finding[]): NeededLine[] {
  const byKey = new Map<string, { need: FactNeed; findings: number }>();
  for (const finding of findings) {
    if (finding.kind !== "unknown") continue;
    const seen = new Set<string>();
    for (const need of finding.needs ?? []) {
      const key = keyOf(need);
      const known = byKey.get(key);
      const states = neededSides(
        SIDES.filter(
          (side) => need.states.includes(side) || (known?.need.states.includes(side) ?? false),
        ),
      );
      const counted = seen.has(key) ? 0 : 1;
      seen.add(key);
      byKey.set(key, {
        need: { ...(known?.need ?? need), states },
        findings: (known?.findings ?? 0) + counted,
      });
    }
  }
  return [...byKey.values()];
}

/** One line `check --fix` offers: a call and a choice of what to state. */
export type FactOption = { readonly need: FactNeed; readonly choice: FactChoice };

/** Both choices of each call, in the order of the calls. */
export function factOptions(lines: readonly NeededLine[]): FactOption[] {
  return lines.flatMap(({ need }) => FACT_CHOICES.map((choice) => ({ need, choice })));
}

/** The options chosen by an answer such as "1 4", or what is wrong with it. */
export function parsePicks(
  answer: string,
  options: readonly FactOption[],
): { kind: "ok"; picks: readonly FactOption[] } | { kind: "error"; message: string } {
  const words = answer
    .trim()
    .split(/[\s,]+/)
    .filter((word) => word !== "");
  const picks: FactOption[] = [];
  for (const word of words) {
    const option = /^\d+$/.test(word) ? options[Number(word) - 1] : undefined;
    if (option === undefined) {
      return {
        kind: "error",
        message: `\`${word}\` is not a line number; give numbers from 1 to ${String(options.length)}`,
      };
    }
    const twice = picks.find((one) => keyOf(one.need) === keyOf(option.need));
    if (twice !== undefined && twice.choice !== option.choice) {
      return {
        kind: "error",
        message: `both lines for \`${option.need.name}\` are chosen; choose one`,
      };
    }
    if (twice === undefined) picks.push(option);
  }
  return { kind: "ok", picks };
}

/**
 * Asks which lines to write, until the answer is valid; an empty answer writes none. Every
 * option is listed with its number and the findings it would decide.
 */
export async function askFactLines(
  ask: Ask,
  lines: readonly NeededLine[],
): Promise<readonly FactOption[]> {
  const options = factOptions(lines);
  const places = new Map(lines.map((line) => [keyOf(line.need), line.findings]));
  const listed = options.map((option, index) => {
    const count = places.get(keyOf(option.need)) ?? 0;
    const decides = option.choice === "nothing" ? ` (${String(count)} not checked)` : "";
    return `  ${String(index + 1)}. ${factChoiceTitle(option.need, option.choice)}${decides}`;
  });
  let text = [
    "A `facts` line in the config decides these calls; stateward does not choose one for you:",
    ...listed,
  ].join("\n");
  for (;;) {
    const answer = await ask(text, "Write which lines (numbers, or Enter for none): ");
    const parsed = parsePicks(answer, options);
    if (parsed.kind === "ok") return parsed.picks;
    text = parsed.message;
  }
}

/**
 * The config text with the chosen lines written, each placed on the text the ones before left.
 * A line that cannot be placed (a computed config) is left out and listed in `skipped`.
 */
export function writeFactLines(
  configFile: string,
  text: string,
  picks: readonly FactOption[],
): { text: string; written: readonly FactOption[]; skipped: readonly FactOption[] } {
  let current = text;
  const written: FactOption[] = [];
  const skipped: FactOption[] = [];
  for (const pick of picks) {
    const edit = factLineEdit(configFile, current, pick.need, pick.choice);
    if (edit === undefined) {
      skipped.push(pick);
      continue;
    }
    current = applyConfigEdit(current, edit);
    written.push(pick);
  }
  return { text: current, written, skipped };
}
