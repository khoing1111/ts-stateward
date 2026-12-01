import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { factsGate, rangeText } from "../src/facts-versions.js";

let dir = "";

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "stateward-facts-versions-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function write(relative: string, text: string): void {
  const file = path.join(dir, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** A project that declares and installs `kit` at `version`. */
function project(version: string): void {
  write("package.json", JSON.stringify({ name: "app", dependencies: { kit: `^${version}` } }));
  write("node_modules/kit/package.json", JSON.stringify({ name: "kit", version }));
}

const FACTS = { kit: { load: { throws: ["KitError"] } } };
const main = (): string => path.join(dir, "src", "main.ts");

function gate(input: {
  facts?: typeof FACTS;
  versions?: Record<string, string>;
  shipped?: typeof FACTS;
  verified?: Record<string, { verified: string; evidence: string }>;
}) {
  return factsGate({
    facts: input.facts ?? {},
    versions: input.versions ?? {},
    shipped: input.shipped ?? {},
    verified: input.verified ?? {},
    configDir: dir,
  });
}

describe("facts tied to versions", () => {
  it("applies the config's lines when the project's version is in their range", () => {
    project("3.4.1");
    const at = gate({ facts: FACTS, versions: { kit: "^3.2.0" } }).at(main());
    expect(at.facts).toEqual(FACTS);
    expect(at.withheldFacts).toEqual([]);
  });

  it("leaves out the config's lines for another version, with the reason a call gets", () => {
    project("4.0.0");
    const at = gate({ facts: FACTS, versions: { kit: "^3.2.0" } }).at(main());
    expect(at.facts).toEqual({});
    expect(at.withheldFacts).toEqual([
      {
        package: "kit",
        source: "config",
        functions: FACTS.kit,
        reason: "the facts stated for `kit` are for `^3.2.0`; the project has `4.0.0`",
        hint: 'check the facts for `kit` against the version the project runs, then add that version to their `"@versions"`',
      },
    ]);
  });

  it("leaves out lines whose package version is not known, and says how to make it known", () => {
    const at = gate({ facts: FACTS, versions: { kit: "^3.2.0" } }).at(main());
    expect(at.withheldFacts.map(({ reason, hint }) => ({ reason, hint }))).toEqual([
      {
        reason: "the facts stated for `kit` are for `^3.2.0`; the kit version is not known",
        hint: "install `kit`, or declare its version in package.json",
      },
    ]);
  });

  it("applies lines without a range on every version", () => {
    project("4.0.0");
    expect(gate({ facts: FACTS }).at(main()).facts).toEqual(FACTS);
  });

  it("leaves out a pack's lines outside the versions they were verified on", () => {
    project("1.2.0");
    const verified = { kit: { verified: ">=0.3.17 <=1.1.2", evidence: "kit 0.3.17 and 1.1.2" } };
    const at = gate({ shipped: FACTS, verified }).at(main());
    expect(at.shippedFacts).toEqual({});
    expect(at.withheldFacts.map(({ source, reason }) => ({ source, reason }))).toEqual([
      {
        source: "shipped",
        reason:
          "stateward's facts for `kit` were verified on `0.3.17` to `1.1.2`; the project has `1.2.0`",
      },
    ]);
    project("1.1.2");
    expect(gate({ shipped: FACTS, verified }).at(main()).shippedFacts).toEqual(FACTS);
  });

  it("writes a range of two bounds as its versions, any other as written", () => {
    expect(rangeText(">=0.3.17 <=1.1.2")).toBe("`0.3.17` to `1.1.2`");
    expect(rangeText("^3.2.0")).toBe("`^3.2.0`");
  });
});
