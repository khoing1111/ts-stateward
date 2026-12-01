import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkFixture, expectMessageStandard } from "@stateward/core/testing";
import type { Finding } from "@stateward/core";
import { nestjs } from "../src/index.js";

export function fixture(name: string): string {
  return fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
}

/** The rules on what a handler receives, which the input fixtures are written for. */
export const INPUT_RULES: readonly string[] = [
  "nestjs/input-type-mismatch",
  "nestjs/validator-type-mismatch",
  "nestjs/optional-allows-null",
  "nestjs/conversion-gives-wrong-value",
  "nestjs/undeclared-fields-accepted",
];

/** The add-on rules the input fixtures are written for, on in every check. */
const INPUT_ADDONS: readonly string[] = ["nestjs/validator-type-mismatch"];

/**
 * The pack's findings over a fixture project, each held to the message standard; with `only`,
 * the findings of those rules; `addons` turns on more add-on rules.
 */
export function check(
  name: string,
  only?: readonly string[],
  addons: readonly string[] = [],
): readonly Finding[] {
  const { findings } = checkFixture(fixture(name), [nestjs()], {}, [...INPUT_ADDONS, ...addons]);
  expectMessageStandard(findings);
  return only === undefined ? findings : findings.filter((one) => only.includes(one.ruleId));
}

/** The parts of a finding a test compares: its kind, file, the code it points at, its text. */
export type Shown = {
  kind: Finding["kind"];
  file: string;
  at: string;
  message: string;
  hint: string;
};

/** A finding's related places, as a test compares them: file, the code, the note. */
export function relatedOf(
  finding: Finding,
  texts: (file: string) => string,
): { file: string; at: string; message: string }[] {
  return (finding.kind === "problem" ? finding.related : []).map((one) => ({
    file: path.basename(one.location.file),
    at: texts(one.location.file).slice(one.location.start, one.location.end),
    message: one.message,
  }));
}

export function shown(findings: readonly Finding[], texts: (file: string) => string): Shown[] {
  return findings.map((finding) => ({
    kind: finding.kind,
    file: path.basename(finding.location.file),
    at: texts(finding.location.file).slice(finding.location.start, finding.location.end),
    message: finding.message,
    hint: finding.hint,
  }));
}
