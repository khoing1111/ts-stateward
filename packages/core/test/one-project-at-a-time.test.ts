import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cachedLibraryFiles, createBackend } from "../src/backend/typescript6.js";
import { drain, filePhaseRun } from "../src/engine.js";
import type { UnitSource } from "../src/engine.js";
import { createChecker, parseConfig } from "../src/internal.js";
import type { Config } from "../src/internal.js";
import { fixturePath } from "./fixture-path.js";
import { literalProbe, plugin, typeTextProbe } from "./probe-plugin.js";

/** A solution tsconfig with two projects (`tsconfig.app.json`, `tsconfig.node.json`). */
const dir = fixturePath("solution");

function config(): Config {
  const parsed = parseConfig(
    {
      preset: "recommended",
      plugins: [plugin({ literals: literalProbe, types: typeTextProbe })],
      facts: { "node:fs": { readFileSync: { throws: ["Error"] } } },
    },
    dir,
  );
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.value;
}

describe("one project at a time", () => {
  it("builds each project's program when the file phase reaches it and lets it go after its files", () => {
    const backend = createBackend({ config: config(), cwd: dir });
    const events: string[] = [];
    const sources = backend.pending(new Map()).map((pending): UnitSource => ({
      tsconfig: pending.tsconfig,
      open: () => {
        events.push(`open ${path.basename(pending.tsconfig)}`);
        return pending.open();
      },
      release: () => {
        events.push(`release ${path.basename(pending.tsconfig)}`);
        pending.release();
      },
    }));
    expect(events).toEqual([]);
    drain(filePhaseRun(config(), dir, sources).steps);
    expect(events).toEqual([
      "open tsconfig.app.json",
      "release tsconfig.app.json",
      "open tsconfig.node.json",
      "release tsconfig.node.json",
    ]);
  });

  it("reports the same findings, projects and notes as a run that keeps every program", () => {
    const kept = createChecker({ config: config(), cwd: dir, cache: false }).check();
    const oneByOne = createChecker({
      config: config(),
      cwd: dir,
      cache: false,
      retainPrograms: false,
    }).check();
    expect(kept.findings.length).toBeGreaterThan(0);
    expect(oneByOne.findings).toEqual(kept.findings);
    expect(oneByOne.stats.projects).toEqual(kept.stats.projects);
    expect(oneByOne.notes).toEqual(kept.notes);
    // Taken from each project before it was let go: its options, and what its types resolve.
    expect(kept.notes?.looseNulls).toEqual([path.join(dir, "tsconfig.node.json")]);
    expect(
      (kept.notes?.unmatchedFacts.length ?? 0) + (kept.notes?.factsNotChecked.length ?? 0),
    ).toBeGreaterThan(0);
  });

  it("drops the library files of a project it let go that the next project does not use", () => {
    const root = mkdtempSync(path.join(tmpdir(), "stateward-libraries-"));
    try {
      const options = { strict: true, target: "ES2022", noEmit: true, types: [] };
      writeFileSync(
        path.join(root, "tsconfig.web.json"),
        JSON.stringify({
          compilerOptions: { ...options, lib: ["ES2022", "DOM"] },
          files: ["web.ts"],
        }),
      );
      writeFileSync(
        path.join(root, "tsconfig.cli.json"),
        JSON.stringify({ compilerOptions: { ...options, lib: ["ES2022"] }, files: ["cli.ts"] }),
      );
      writeFileSync(path.join(root, "web.ts"), "export const title = document.title;\n");
      writeFileSync(path.join(root, "cli.ts"), "export const answer: number = 42;\n");
      const parsed = parseConfig(
        {
          preset: "recommended",
          tsconfig: ["tsconfig.web.json", "tsconfig.cli.json"],
          plugins: [],
        },
        root,
      );
      if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
      const [web, cli] = createBackend({ config: parsed.value, cwd: root }).pending(new Map());
      if (web === undefined || cli === undefined) throw new Error("expected two projects");
      const dom = (): boolean =>
        cachedLibraryFiles().some((file) => path.basename(file) === "lib.dom.d.ts");
      web.open();
      expect(dom()).toBe(true);
      web.release();
      cli.open();
      expect(dom()).toBe(false);
      // What the next project uses stays parsed for it.
      expect(cachedLibraryFiles().some((file) => path.basename(file) === "lib.es2022.d.ts")).toBe(
        true,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
