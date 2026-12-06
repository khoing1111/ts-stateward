import { describe, expect, it } from "vitest";
import {
  renewEveryFiles,
  MemoryBudgetError,
  createChecker,
  describePlan,
  parseConfig,
  planMemory,
} from "../src/internal.js";
import type { FileRule, MemoryPlan, ProjectPlan } from "../src/internal.js";
import { fixturePath } from "./fixture-path.js";
import { callProbe, plugin, propertyProbe, typeTextProbe } from "./probe-plugin.js";

/** A large app: 21,600 files, 97 M characters (62 M of code), 10,800 own files of 35 M. */
const large = {
  files: 21_600,
  chars: 97_000_000,
  codeChars: 62_000_000,
  ownFiles: 10_800,
  ownChars: 35_000_000,
};
/** A small app. */
const small = {
  files: 1_500,
  chars: 19_000_000,
  codeChars: 12_000_000,
  ownFiles: 550,
  ownChars: 6_600_000,
};
/**
 * A server whose program is mostly a library's declaration files, themselves mostly comments:
 * 297 M characters, 106 M of code. Measured: it finishes with one type checker in a 6,144 MB heap.
 */
const server = {
  files: 28_200,
  chars: 297_000_000,
  codeChars: 106_000_000,
  ownFiles: 12_400,
  ownChars: 50_000_000,
};
/** 40,000 own files of three lines: 481 MB once parsed and bound, measured. */
const manySmall = {
  files: 40_057,
  chars: 7_200_000,
  codeChars: 5_600_000,
  ownFiles: 40_000,
  ownChars: 6_700_000,
};

function fits(plan: MemoryPlan): readonly ProjectPlan[] {
  if (plan.kind !== "fits") throw new Error(`expected a plan that fits, got ${plan.kind}`);
  return plan.projects;
}

describe("the memory budget's plan", () => {
  it("keeps one type checker when the budget has room for it", () => {
    const plan = planMemory(8192, [{ tsconfig: "/app/tsconfig.json", size: large }], false);
    expect(fits(plan)).toEqual([
      { tsconfig: "/app/tsconfig.json", files: 10_800, slices: 1, filesPerChecker: 10_800 },
    ]);
    if (plan.kind === "fits") expect(describePlan(plan, (file) => file)).toBeUndefined();
  });

  it("keeps one type checker for a large app when the budget holds it, though a small slice costs more a character", () => {
    // One checker for all 10,822 files of such an app was measured at about 1,060 MB, and the
    // whole check under 4 GB of live heap: 6,144 MB holds it.
    for (const mb of [6144, 5120]) {
      expect(fits(planMemory(mb, [{ tsconfig: "t", size: large }], false))[0]?.slices).toBe(1);
    }
  });

  it("plans a slice at the cost of a small checker: a few large slices cost as much as one checker", () => {
    // Measured: 3 slices of 3,608 files under 4,096 MB peaked at 4,046 MB live, above one checker
    // for all files; the third slice made most of the types.
    const [project] = fits(planMemory(4096, [{ tsconfig: "t", size: large }], false));
    expect(project?.slices).toBeGreaterThan(3);
  });

  it("keeps one type checker for a few hundred long files when it costs less than a slice", () => {
    const longFiles = {
      files: 1_000,
      chars: 50_000_000,
      codeChars: 40_000_000,
      ownFiles: 300,
      ownChars: 30_000_000,
    };
    for (const mb of [3840, 4096]) {
      expect(fits(planMemory(mb, [{ tsconfig: "t", size: longFiles }], false))[0]?.slices).toBe(1);
    }
    const below = planMemory(3072, [{ tsconfig: "t", size: longFiles }], false);
    if (below.kind !== "below-floor") throw new Error("3 GB is below this project's floor");
    expect(planMemory(below.neededMb, [{ tsconfig: "t", size: longFiles }], false).kind).toBe(
      "fits",
    );
  });

  it("reads a program by its code, not its comments: a budget that finished a server still fits it", () => {
    for (const mb of [8192, 6144]) {
      expect(planMemory(mb, [{ tsconfig: "t", size: server }], false).kind).toBe("fits");
    }
  });

  it("counts each file: many small files need more than their characters say", () => {
    // Parsing and binding alone took 481 MB, so 512 MB cannot hold a checker as well.
    expect(planMemory(512, [{ tsconfig: "t", size: manySmall }], false).kind).toBe("below-floor");
    expect(planMemory(1536, [{ tsconfig: "t", size: manySmall }], false).kind).toBe("fits");
  });

  it("starts more type checkers, of fewer files, as the budget shrinks", () => {
    const slices = [8192, 6144, 5120, 4096].map(
      (mb) => fits(planMemory(mb, [{ tsconfig: "t", size: large }], false))[0]?.slices ?? 0,
    );
    expect(slices[0]).toBe(1);
    for (const [at, count] of slices.entries()) {
      expect(count).toBeGreaterThanOrEqual(slices[at - 1] ?? 1);
    }
    expect(slices.at(-1)).toBeGreaterThan(1);
    const [project] = fits(planMemory(4096, [{ tsconfig: "t", size: large }], false));
    if (project === undefined) throw new Error("one project");
    // Every file is in a slice, and no slice is empty.
    expect(project.slices * project.filesPerChecker).toBeGreaterThanOrEqual(project.files);
    expect((project.slices - 1) * project.filesPerChecker).toBeLessThan(project.files);
  });

  it("stops below what parsing and binding needs, and names a budget that is enough", () => {
    const plan = planMemory(2048, [{ tsconfig: "/app/tsconfig.json", size: large }], false);
    if (plan.kind !== "below-floor") throw new Error("2 GB is below this project's floor");
    expect(plan.neededMb % 256).toBe(0);
    expect(plan.neededMb).toBeGreaterThan(2048);
    expect(planMemory(plan.neededMb, [{ tsconfig: "t", size: large }], false).kind).toBe("fits");
    expect(planMemory(plan.neededMb - 256, [{ tsconfig: "t", size: large }], false).kind).toBe(
      "below-floor",
    );
    const error = new MemoryBudgetError(plan, "tsconfig.json");
    expect(error.message).toBe(
      `memory budget 2,048 MB is below the ${plan.neededMb.toLocaleString("en-US")} MB \`tsconfig.json\` needs: 21,600 files to parse and bind, 97 million characters`,
    );
    expect(error.hint).toBe(
      `set \`--max-memory ${String(plan.neededMb)}\` or \`maxMemory: ${String(plan.neededMb)}\` in the config, or more`,
    );
  });

  it("needs more when the programs are kept than when one project is built at a time", () => {
    const projects = [
      { tsconfig: "a", size: large },
      { tsconfig: "b", size: large },
    ];
    const oneAtATime = planMemory(4096, projects, false);
    const kept = planMemory(4096, projects, true);
    expect(oneAtATime.kind).toBe("fits");
    expect(kept.kind).toBe("below-floor");
  });

  it("gives the same plan for the same input", () => {
    const projects = [
      { tsconfig: "a", size: large },
      { tsconfig: "b", size: small },
    ];
    expect(planMemory(5000, projects, false)).toEqual(planMemory(5000, projects, false));
  });

  it("is printed once, with the slices of each project it slices", () => {
    const one: MemoryPlan = {
      kind: "fits",
      budgetMb: 3072,
      projects: [{ tsconfig: "/app/tsconfig.json", files: 3600, slices: 4, filesPerChecker: 900 }],
    };
    expect(describePlan(one, (file) => file)).toBe(
      "memory budget 3,072 MB: 4 slices of about 900 files",
    );
    const two: MemoryPlan = {
      kind: "fits",
      budgetMb: 4096,
      projects: [
        { tsconfig: "/app/a.json", files: 3600, slices: 4, filesPerChecker: 900 },
        { tsconfig: "/app/b.json", files: 100, slices: 1, filesPerChecker: 100 },
      ],
    };
    expect(describePlan(two, (file) => file.replace("/app/", ""))).toBe(
      "memory budget 4,096 MB: `a.json` in 4 slices of about 900 files",
    );
  });
});

describe("a check under a memory budget", () => {
  const dir = fixturePath("union-order");
  const parsed = parseConfig(
    {
      preset: "recommended",
      plugins: [plugin({ calls: callProbe, types: typeTextProbe, reads: propertyProbe })],
    },
    dir,
  );
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  const config = parsed.value;

  it("reports the same findings with 1, 2 and 4 type checkers", () => {
    const findings = [4, 2, 1].map(
      (filesPerChecker) =>
        createChecker({
          config,
          cwd: dir,
          cache: false,
          retainPrograms: false,
          slicing: { renewBefore: renewEveryFiles(filesPerChecker) },
        }).check().findings,
    );
    expect(findings[0]?.length).toBeGreaterThan(0);
    expect(findings[1]).toEqual(findings[0]);
    expect(findings[2]).toEqual(findings[0]);
  });

  it("stops before building anything when the budget is below the floor", () => {
    let ran = 0;
    const calls: FileRule = {
      ...callProbe,
      check: (ctx) => {
        ran += 1;
        callProbe.check(ctx);
      },
    };
    const counting = parseConfig({ preset: "recommended", plugins: [plugin({ calls })] }, dir);
    if (!counting.ok) throw new Error(counting.errors.join("\n"));
    const checker = createChecker({
      config: counting.value,
      cwd: dir,
      cache: false,
      memory: { mb: 1 },
    });
    expect(() => checker.check()).toThrow(MemoryBudgetError);
    expect(ran).toBe(0);
  });

  it("tells the plan before the check", () => {
    const plans: MemoryPlan[] = [];
    createChecker({
      config,
      cwd: dir,
      cache: false,
      memory: { mb: 4096, planned: (plan) => plans.push(plan) },
    }).check();
    expect(plans).toEqual([
      {
        kind: "fits",
        budgetMb: 4096,
        projects: [{ tsconfig: `${dir}/tsconfig.json`, files: 5, slices: 1, filesPerChecker: 5 }],
      },
    ]);
  });
});
