import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CLASSES, DRIVERS, LOCKS, METHODS, VERSION_RULES } from "../src/facts.js";

/** A file of a TypeORM version the facts cite, and the lines when it gives them. */
type Citation = { version: string; file: string; from: number | undefined; to: number | undefined };

const CITED =
  /typeorm (\d+\.\d+\.\d+) (?:declarations|source), ([\w./-]+\.(?:d\.ts|js))(?::(\d+)(?:-(\d+))?)?/g;

function citations(): Citation[] {
  const texts = [
    ...Object.values(CLASSES),
    ...Object.values(METHODS).flatMap((methods) => Object.values(methods)),
    ...Object.values(DRIVERS),
    ...Object.values(LOCKS),
    ...Object.values(VERSION_RULES),
  ].map((entry) => entry.evidence);
  const found = new Map<string, Citation>();
  for (const text of texts) {
    for (const match of text.matchAll(CITED)) {
      const [whole, version = "", file = "", from, to] = match;
      found.set(whole, {
        version,
        file,
        from: from === undefined ? undefined : Number(from),
        to: to === undefined ? (from === undefined ? undefined : Number(from)) : Number(to),
      });
    }
  }
  return [...found.values()];
}

/**
 * Where each version's package is: 0.3.17 is the pack's own dev dependency; other versions come
 * from `STATEWARD_TYPEORM_SOURCES` (`0.3.28=/path/to/typeorm,1.1.3=/path/…`) when it names them.
 */
function packageOf(version: string): string | undefined {
  if (version === "0.3.17") {
    return realpathSync(fileURLToPath(new URL("../node_modules/typeorm", import.meta.url)));
  }
  for (const pair of (process.env.STATEWARD_TYPEORM_SOURCES ?? "").split(",")) {
    const [name, dir] = pair.split("=");
    if (name === version && dir !== undefined && existsSync(dir)) return dir;
  }
  return undefined;
}

/**
 * The words a cited line range holds, so a citation that drifts is caught: by version and file,
 * or, where one file is cited for several facts, by version, file and first line.
 */
const HOLDS: Readonly<Record<string, string>> = {
  "0.3.17 query-builder/SelectQueryBuilder.js": "optimistic",
  "0.3.17 find-options/FindOneOptions.d.ts": "for_key_share",
  "0.3.28 query-builder/SelectQueryBuilder.js": "invalidWhereValuesBehavior",
  "1.1.3 query-builder/SelectQueryBuilder.js": "invalidWhereValuesBehavior",
};

describe("the evidence of the TypeORM facts table", () => {
  const all = citations();

  it("cites files of 0.3.17, the version installed for the tests", () => {
    expect(all.filter((one) => one.version === "0.3.17").length).toBeGreaterThan(10);
  });

  for (const citation of all) {
    const dir = packageOf(citation.version);
    const lines =
      citation.from === undefined ? "" : `:${String(citation.from)}-${String(citation.to)}`;
    it.skipIf(dir === undefined)(`typeorm ${citation.version} has ${citation.file}${lines}`, () => {
      const file = path.join(dir ?? "", citation.file);
      expect(existsSync(file)).toBe(true);
      if (citation.from === undefined || citation.to === undefined) return;
      const text = readFileSync(file, "utf8").split("\n");
      expect(text.length).toBeGreaterThanOrEqual(citation.to);
      const cited = `${citation.version} ${citation.file}`;
      const held = HOLDS[`${cited}:${String(citation.from)}`] ?? HOLDS[cited];
      expect(held).toBeDefined();
      expect(text.slice(citation.from - 1, citation.to).join("\n")).toContain(held ?? "");
    });
  }
});
