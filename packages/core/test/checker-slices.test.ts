import path from "node:path";
import { describe, expect, it } from "vitest";
import { createBackend } from "../src/backend/typescript6.js";
import { createChecker, parseConfig } from "../src/internal.js";
import type { Config, Plugin } from "../src/internal.js";
import { fixturePath, posix } from "./fixture-path.js";
import {
  callProbe,
  indexProbe,
  plugin as probe,
  propertyProbe,
  typeTextProbe,
} from "./probe-plugin.js";

const dir = fixturePath("probe");

function configOf(plugins: readonly Plugin[]): Config {
  const parsed = parseConfig({ preset: "recommended", plugins }, dir);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.value;
}

describe("a new type checker on the same parsed program", () => {
  it("gives new queries and keeps every parsed file", () => {
    const backend = createBackend({ config: configOf([]), cwd: dir });
    const [unit] = backend.open(new Map());
    if (unit === undefined) throw new Error("the probe fixture has one project");
    const a = posix(path.join(dir, "a.ts"));
    const parsed = unit.sourceFile(a);
    const before = unit.types;
    const fingerprint = unit.fingerprint(a);

    unit.renewChecker();

    expect(unit.types).not.toBe(before);
    expect(unit.sourceFile(a)).toBe(parsed);
    expect(unit.fingerprint(a)).toBe(fingerprint);
  });

  it("reports the same findings with a checker per file, in either order, as with one", () => {
    const config = configOf([probe({ calls: callProbe })]);
    const one = createChecker({ config, cwd: dir, cache: false }).check();
    const perFile = createChecker({
      config,
      cwd: dir,
      cache: false,
      slicing: { filesPerChecker: () => 1, reversed: true },
    }).check();
    expect(one.findings.length).toBeGreaterThan(0);
    expect(perFile.findings).toEqual(one.findings);
  });

  it("prints a union's members in one order, whatever the checker created first", () => {
    const unions = fixturePath("union-order");
    const parsed = parseConfig(
      {
        preset: "recommended",
        plugins: [probe({ types: typeTextProbe, reads: propertyProbe, index: indexProbe })],
      },
      unions,
    );
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const messages = (slicing?: { filesPerChecker: () => number; reversed: true }) =>
      createChecker({
        config: parsed.value,
        cwd: unions,
        cache: false,
        ...(slicing === undefined ? {} : { slicing }),
      })
        .check()
        .findings.map((finding) => finding.message);
    // a.ts names `J` before `I`, so one checker creates `J` first; a new one for b.ts does not.
    // c.ts reads `kind` of `I | J`: the property TypeScript makes for the union lists `J`'s
    // declaration first after a.ts; the id names `I`'s, the first in the file, either way.
    // wide.ts: a union too long to print whole is cut at the end, never shortened inside, where
    // what TypeScript leaves out depends on the same order (a.ts names "member-30" first).
    const members = Array.from(
      { length: 30 },
      (_, i) => `"member-${String(i + 1).padStart(2, "0")}"`,
    ).join(" | ");
    const wide = `Record<string, ${members}>`;
    const expected = [
      "probeJ: J",
      "probeI: I",
      // A string's index signature: the probe reports every variable that has one.
      "probeLast: [number]: string",
      'probeLast: "member-30"',
      "probeValue: I | J | null | undefined",
      "probeIndex: [string]: I | J",
      "probeIndex: Record<string, I | J>",
      "kind -> types.ts#I.kind",
      // Text a fix writes into the code is never cut.
      `probeWide: [string]: ${members}`,
      `probeWide: ${wide.slice(0, 317)}...`,
    ];
    expect(messages()).toEqual(expected);
    expect(messages({ filesPerChecker: () => 1, reversed: true })).toEqual(expected);
  });
});
