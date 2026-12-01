import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkFixture, expectMessageStandard } from "@stateward/core/testing";
import type { Finding, RuleConfig } from "@stateward/core";
import { node } from "../src/index.js";

export function fixture(name: string): string {
  return fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
}

/** The pack's rules are add-ons (off by default): every fixture turns both on. */
export const ADDONS = ["node/abort-signal-not-passed", "node/external-data-not-validated"];

/** The pack's findings of one rule over a fixture project, each held to the message standard. */
export function check(
  name: string,
  rule: string,
  config: Record<string, RuleConfig> = {},
): readonly Finding[] {
  const { findings } = checkFixture(fixture(name), [node()], config, ADDONS);
  expectMessageStandard(findings);
  return findings.filter((finding) => finding.ruleId === `node/${rule}`);
}

/** The parts of a finding a test compares: its kind, the code it points at, its text. */
export type Shown = {
  kind: Finding["kind"];
  at: string;
  message: string;
  hint: string;
};

export function shown(findings: readonly Finding[]): Shown[] {
  return findings.map((finding) => ({
    kind: finding.kind,
    at: readFileSync(finding.location.file, "utf8").slice(
      finding.location.start,
      finding.location.end,
    ),
    message: finding.message,
    hint: finding.hint,
  }));
}

/** The titles of a finding's fixes; none for an unknown. */
export function fixTitles(finding: Finding | undefined): readonly string[] {
  return finding?.kind === "problem" ? finding.fixes.map((fix) => fix.title) : [];
}
