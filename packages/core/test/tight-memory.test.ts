import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  MemoryBudgetError,
  TightMemoryDeclined,
  createChecker,
  describeTight,
  parseConfig,
  tightMemory,
} from "../src/internal.js";
import type { TightMemory } from "../src/internal.js";
import type { ProgramSize } from "../src/backend/program-size.js";
import { fixturePath } from "./fixture-path.js";

/** A program of `files` files of 1,000 code characters each, all of them the project's own. */
function sizeOf(files: number): ProgramSize {
  return {
    files,
    chars: files * 1200,
    codeChars: files * 1000,
    ownFiles: files,
    ownChars: files * 1200,
  };
}

const project = (files: number) => ({ tsconfig: "/p/tsconfig.json", size: sizeOf(files) });
const MACHINE = 16_384;

describe("a limit that is tight", () => {
  it("is not tight while the parsed code and 50 files of a checker fit in 70% of the limit", () => {
    expect(
      tightMemory({
        limitMb: 4096,
        projects: [project(1000)],
        keepsPrograms: false,
        machineMb: MACHINE,
      }),
    ).toBeUndefined();
  });

  it("is tight when they do not, and says what they need and what to raise it to", () => {
    // 1,000 files: 50 base + 100 parsed base + 3.4 MB/1,000 files... a large program: 400,000 files' worth.
    const tight = tightMemory({
      limitMb: 3072,
      projects: [project(60_000)],
      keepsPrograms: false,
      machineMb: MACHINE,
    });
    expect(tight).toBeDefined();
    if (tight === undefined) return;
    expect(tight.limitMb).toBe(3072);
    expect(tight.neededMb).toBeGreaterThan(3072 * 0.7);
    // Raised so the fixed part is under half: a multiple of 512, more than the limit.
    expect(tight.suggestedMb).toBeDefined();
    expect((tight.suggestedMb ?? 0) % 512).toBe(0);
    expect(tight.suggestedMb ?? 0).toBeGreaterThan(3072);
    expect(tight.machineMb).toBe(MACHINE);
  });

  it("names the machine's memory when the machine cannot give the raised limit", () => {
    const tight = tightMemory({
      limitMb: 3072,
      projects: [project(60_000)],
      keepsPrograms: false,
      machineMb: 4096,
    });
    expect(tight?.suggestedMb).toBeUndefined();
    expect(tight === undefined ? "" : describeTight(tight)).toContain(
      "this machine can give about 4,096 MB, which is not enough to raise the limit",
    );
  });

  it("counts the other projects' programs when programs are kept", () => {
    const projects = [project(20_000), { tsconfig: "/q/tsconfig.json", size: sizeOf(20_000) }];
    const one = tightMemory({ limitMb: 3000, projects, keepsPrograms: false, machineMb: MACHINE });
    const kept = tightMemory({ limitMb: 3000, projects, keepsPrograms: true, machineMb: MACHINE });
    expect(one).toBeUndefined();
    expect(kept).toBeDefined();
  });

  it("is said in plain words with the numbers and the fix", () => {
    const tight: TightMemory = {
      limitMb: 3072,
      neededMb: 2400,
      tsconfig: "/p/tsconfig.json",
      suggestedMb: 5120,
      machineMb: 16_384,
    };
    expect(describeTight(tight)).toBe(
      "memory is tight: the parsed code and one type checker need about 2,400 MB of the 3,072 MB limit, so the check may be slow or run out of memory\n" +
        "  = fix: raise the limit with `--max-memory 5120` or `maxMemory: 5120` in the config",
    );
  });
});

describe("a check with a tight limit", () => {
  const dir = fixturePath("probe");
  const config = () => {
    const parsed = parseConfig({ preset: "recommended", plugins: [] }, dir);
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    return parsed.value;
  };
  // The probe project is a few hundred MB at least once parsed: a 150 MB limit is tight.
  const limitMb = 150;

  it("tells the callback before anything is built, and continues when it says so", () => {
    const told: TightMemory[] = [];
    const result = createChecker({
      config: config(),
      cwd: dir,
      cache: false,
      memory: {
        mb: limitMb,
        slices: false,
        tight: (tight) => {
          told.push(tight);
          return "continue";
        },
      },
    }).check();
    expect(told).toHaveLength(1);
    expect(told[0]?.limitMb).toBe(limitMb);
    expect(path.basename(told[0]?.tsconfig ?? "")).toBe("tsconfig.json");
    expect(result.findings).toBeDefined();
  });

  it("stops with TightMemoryDeclined when the callback says stop", () => {
    expect(() =>
      createChecker({
        config: config(),
        cwd: dir,
        cache: false,
        memory: { mb: limitMb, slices: false, tight: () => "stop" },
      }).check(),
    ).toThrow(TightMemoryDeclined);
  });

  it("is not told when the limit is not tight", () => {
    let told = 0;
    createChecker({
      config: config(),
      cwd: dir,
      cache: false,
      memory: {
        mb: 8192,
        slices: false,
        tight: () => {
          told += 1;
          return "continue";
        },
      },
    }).check();
    expect(told).toBe(0);
  });

  it("with slices off, a limit below the floor is no error; with slices on it is", () => {
    const run = (slices: boolean) =>
      createChecker({
        config: config(),
        cwd: dir,
        cache: false,
        memory: { mb: 100, slices },
      }).check();
    expect(() => run(false)).not.toThrow();
    expect(() => run(true)).toThrow(MemoryBudgetError);
  });
});
