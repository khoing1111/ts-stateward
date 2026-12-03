import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createChecker,
  emptyCache,
  parseConfig,
  parseSnapshot,
  toSnapshot,
} from "../src/internal.js";
import type {
  Config,
  Json,
  LazyRule,
  OptionSpecs,
  Plugin,
  PluginAnalysis,
  ProjectRule,
  ResultCache,
  Rule,
} from "../src/internal.js";
import { missingAnalysis } from "../src/analyses.js";
import { RuleReadsError, loadRule, loadRules } from "../src/lazy.js";
import { expectMessageStandard } from "../src/testing.js";
import { meta } from "./probe-plugin.js";

/*
 * Analyses: a pack publishes one, a rule of another pack reads it. The publisher
 * here measures each file; the reader reports what it read.
 */

let dir = "";
const file = (name: string): string => path.join(dir, name);

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "stateward-analyses-"));
  writeFileSync(
    path.join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: { strict: true, noEmit: true, types: [] },
      files: ["a.ts", "b.ts"],
    }),
  );
  writeFileSync(file("a.ts"), "export const a = 1;\n");
  writeFileSync(file("b.ts"), "export const b = 2;\n");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** The analysis `measure/sizes`: whether the project has a file longer than 40 characters. */
type Sizes = { readonly long: boolean };

/** How often the publisher's two sides ran. */
type Counts = { summarized: number; solved: number; checked: number };

function publisher(counts: Counts, solve?: () => Json, failOn?: string): Plugin {
  const sizes: PluginAnalysis = {
    summarize: (ctx) => {
      counts.summarized++;
      if (failOn !== undefined && path.basename(ctx.file) === failOn) throw new Error("no size");
      return ctx.sourceFile.text.length;
    },
    solve: (summaries) => {
      counts.solved++;
      if (solve !== undefined) return solve();
      const long = [...summaries.values()].some(
        (length) => typeof length === "number" && length > 40,
      );
      return { long };
    },
  };
  const own: ProjectRule = {
    kind: "project",
    meta,
    summarize: () => 0,
    check: () => undefined,
  };
  return { name: "measure", description: "measure", rules: { own }, analyses: { sizes } };
}

/** A rule of another pack that reads `measure/sizes`, and reports a file named in a comment. */
function reader(counts: Counts): ProjectRule {
  const rule: ProjectRule<string, OptionSpecs, string, { "measure/sizes": Sizes }> = {
    kind: "project",
    meta,
    reads: ["measure/sizes"],
    summarize: (ctx) => (ctx.sourceFile.text.includes("// mark") ? "marked" : "plain"),
    check(summaries, ctx) {
      counts.checked++;
      const { long } = ctx.analyses["measure/sizes"];
      for (const [summarized, summary] of summaries) {
        if (summary !== "marked") continue;
        ctx.report({
          message: long ? "marked, project has a long file" : "marked",
          hint: "h",
          location: { file: summarized, start: 0, end: 0 },
        });
      }
    },
  };
  return rule;
}

function configOf(plugins: readonly unknown[], rules: Record<string, string>): Config {
  const parsed = parseConfig({ plugins, rules }, dir);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.value;
}

function setup(cache: ResultCache = emptyCache(), solve?: () => Json) {
  const counts: Counts = { summarized: 0, solved: 0, checked: 0 };
  const plugins = [
    publisher(counts, solve),
    { name: "web", description: "web", rules: { routes: reader(counts) } },
  ];
  // The publisher's own rule is off: the analysis runs because a rule that is on reads it.
  const config = configOf(plugins, { "web/routes": "error" });
  const checker = createChecker({ config, cwd: dir, cache });
  return { counts, checker };
}

const messages = (result: { findings: readonly { message: string }[] }): string[] =>
  result.findings.map((finding) => finding.message);

/**
 * The publisher's own rule reading the analysis's summaries (`analysisSummaries`): it reports the
 * length of every file the summaries hold, so it depends on more than the solved value.
 */
function ownReader(counts: Counts): Plugin {
  const lengths: ProjectRule = {
    kind: "project",
    meta,
    reads: ["measure/sizes"],
    summarize: () => undefined,
    check(_summaries, ctx) {
      counts.checked++;
      for (const [summarized, length] of ctx.analysisSummaries("measure/sizes")) {
        ctx.report({
          message: `length ${JSON.stringify(length)}`,
          hint: "h",
          location: { file: summarized, start: 0, end: 0 },
        });
      }
    },
  };
  const plugin = publisher(counts);
  return { ...plugin, rules: { ...plugin.rules, lengths } };
}

describe("analysis summaries", () => {
  it("are read by the publisher's own rule, which is checked again when one changes", () => {
    const counts: Counts = { summarized: 0, solved: 0, checked: 0 };
    const config = configOf([ownReader(counts)], { "measure/lengths": "error" });
    const checker = createChecker({ config, cwd: dir });
    expect(messages(checker.check())).toEqual(["length 20", "length 20"]);
    // a.ts is longer, but no file is long: the solved value is the same, the summaries are not.
    const longer = checker.check(new Map([[file("a.ts"), "export const a = 11;\n"]]));
    expect(messages(longer)).toEqual(["length 21", "length 20"]);
    expect(counts.checked).toBe(2);
  });

  it("are refused to a rule of another pack, as a failure of that rule", () => {
    const counts: Counts = { summarized: 0, solved: 0, checked: 0 };
    const foreign: ProjectRule = {
      kind: "project",
      meta,
      reads: ["measure/sizes"],
      summarize: () => undefined,
      check(_summaries, ctx) {
        ctx.analysisSummaries("measure/sizes");
      },
    };
    const config = configOf(
      [publisher(counts), { name: "web", description: "web", rules: { foreign } }],
      { "web/foreign": "error" },
    );
    const result = createChecker({ config, cwd: dir }).check();
    expect(result.findings).toEqual([
      expect.objectContaining({
        kind: "failure",
        ruleId: "web/foreign",
        message:
          "rule web/foreign failed: web/foreign asked for the summaries of measure/sizes: a rule reads the summaries only of an analysis it lists in `reads` and its own plugin publishes",
      }),
    ]);
  });
});

describe("analyses", () => {
  it("run once per check for a rule that reads them, with the publisher's rules off", () => {
    const { counts, checker } = setup();
    const first = checker.check(new Map([[file("a.ts"), "export const a = 1; // mark\n"]]));
    expect(messages(first)).toEqual(["marked"]);
    expect(counts).toEqual({ summarized: 2, solved: 1, checked: 1 });
  });

  it("check a reading rule again only when what the analysis gives changes", () => {
    const { counts, checker } = setup();
    const marked = "export const a = 1; // mark\n";
    checker.check(new Map([[file("a.ts"), marked]]));

    // b.ts is longer, but no file is long yet: solved again, the same result, no new check.
    const longer = "export const b = 22222;\n";
    checker.check(
      new Map([
        [file("a.ts"), marked],
        [file("b.ts"), longer],
      ]),
    );
    expect(counts).toEqual({ summarized: 3, solved: 2, checked: 1 });

    // b.ts is now long: the analysis changed, so the rule is checked again.
    const long = "export const b = 2222222222222222222222222222;\n";
    const changed = checker.check(
      new Map([
        [file("a.ts"), marked],
        [file("b.ts"), long],
      ]),
    );
    expect(messages(changed)).toEqual(["marked, project has a long file"]);
    expect(counts).toEqual({ summarized: 4, solved: 3, checked: 2 });

    // a.ts goes back to its text on disk: both its summaries change, so both sides run again.
    const unmarked = checker.check(new Map([[file("b.ts"), long]]));
    expect(messages(unmarked)).toEqual([]);
    expect(counts).toEqual({ summarized: 5, solved: 4, checked: 3 });
  });

  it("keep the analysis's fingerprint on disk: an unchanged project is not solved again", () => {
    const cache = emptyCache();
    const first = setup(cache);
    first.checker.check();
    expect(first.counts.solved).toBe(1);
    const fromDisk = parseSnapshot(JSON.parse(JSON.stringify(toSnapshot(cache))));
    expect(fromDisk.analyses.size).toBe(1);
    const second = setup(fromDisk);
    second.checker.check();
    expect(second.counts).toEqual({ summarized: 0, solved: 0, checked: 0 });
    // Only the rule's summary changes (a.ts keeps its length): the analysis's fingerprint holds,
    // and it is solved again only for the value the rule's check reads.
    const sameLength = "// mark\nexport {};\n\n";
    expect(sameLength.length).toBe("export const a = 1;\n".length);
    const marked = second.checker.check(new Map([[file("a.ts"), sameLength]]));
    expect(messages(marked)).toEqual(["marked"]);
    expect(second.counts).toEqual({ summarized: 1, solved: 1, checked: 1 });
  });

  it("report the rule not checked when the publisher is not in the config", () => {
    const counts: Counts = { summarized: 0, solved: 0, checked: 0 };
    const config = configOf(
      [{ name: "web", description: "web", rules: { routes: reader(counts) } }],
      {
        "web/routes": "error",
      },
    );
    const result = createChecker({ config, cwd: dir }).check();
    expect(result.findings).toEqual([
      expect.objectContaining({
        kind: "unknown",
        ruleId: "web/routes",
        message:
          "not checked: `web/routes` reads `measure/sizes`, and the `measure` pack is not in `plugins`",
        hint: "add `measure()` to `plugins`",
      }),
    ]);
    expectMessageStandard(result.findings);
    expect(counts.checked).toBe(0);
  });

  it("say what is not checked, and how to fix it, when the publisher does not publish the analysis", () => {
    const text = missingAnalysis("web/routes", "measure/lengths", {
      kind: "no-analysis",
      plugin: "measure",
      name: "lengths",
    });
    expect(text).toEqual({
      message:
        "not checked: `web/routes` reads `measure/lengths`, which the `measure` pack in `plugins` does not publish",
      hint: "update the `measure` pack to a version that publishes `lengths`",
    });
    expectMessageStandard([
      {
        kind: "unknown",
        ruleId: "web/routes",
        location: { file: "a.ts", start: 0, end: 0 },
        ...text,
      },
    ]);
  });

  it("make a failing solve a failure of the rule that reads it", () => {
    const { counts, checker } = setup(emptyCache(), () => {
      throw new Error("broken");
    });
    const result = checker.check();
    expect(result.findings).toEqual([
      expect.objectContaining({
        kind: "failure",
        ruleId: "web/routes",
        message: "rule web/routes failed: broken (in analysis measure/sizes)",
      }),
    ]);
    expect(counts.checked).toBe(0);
  });

  it("fail for this check when a file cannot be summarized: no reader runs, each fails once", () => {
    const counts: Counts = { summarized: 0, solved: 0, checked: 0 };
    const plugins = [
      publisher(counts, undefined, "b.ts"),
      { name: "web", description: "web", rules: { r1: reader(counts), r2: reader(counts) } },
    ];
    const config = configOf(plugins, { "web/r1": "error", "web/r2": "error" });
    const result = createChecker({ config, cwd: dir }).check();
    expect(
      result.findings.map((finding) => [
        finding.kind,
        finding.ruleId,
        path.basename(finding.location.file),
        finding.message,
      ]),
    ).toEqual([
      ["failure", "web/r1", "b.ts", "rule web/r1 failed: no size (in analysis measure/sizes)"],
      ["failure", "web/r2", "b.ts", "rule web/r2 failed: no size (in analysis measure/sizes)"],
    ]);
    expect(counts).toEqual({ summarized: 2, solved: 0, checked: 0 });
  });
});

describe("the config's checks of analyses", () => {
  const counts: Counts = { summarized: 0, solved: 0, checked: 0 };
  const errorsOf = (plugins: readonly unknown[]): readonly string[] => {
    const parsed = parseConfig({ plugins }, dir);
    return parsed.ok ? [] : parsed.errors;
  };
  const withAnalyses = (analyses: unknown) => ({
    name: "measure",
    description: "measure",
    rules: {},
    analyses,
  });

  it.each([
    [[], "analyses must be an object of analysis names to { summarize, solve }"],
    [
      { Sizes: { summarize: () => 0, solve: () => 0 } },
      'analysis "Sizes" must be named in kebab-case',
    ],
    [{ sizes: { summarize: () => 0 } }, 'analysis "sizes": summarize and solve must be functions'],
  ])("refuse a malformed analysis %#", (analyses, error) => {
    expect(errorsOf([withAnalyses(analyses)]).join("\n")).toContain(error);
  });

  it.each([
    ["measure/sizes", undefined],
    ["sizes", 'reads: "sizes" is not an analysis id "<plugin>/<name>"'],
    ["measure/Sizes", 'reads: "measure/Sizes" is not an analysis id'],
  ])("check that a rule reads analysis ids: %s", (id, error) => {
    const rule = { ...reader(counts), reads: [id] };
    const errors = errorsOf([{ name: "web", description: "web", rules: { routes: rule } }]);
    if (error === undefined) expect(errors).toEqual([]);
    else expect(errors.join("\n")).toContain(error);
  });

  it("refuse a read of an analysis the loaded publisher does not publish", () => {
    const rule = { ...reader(counts), reads: ["measure/lengths"] };
    const errors = errorsOf([
      publisher(counts),
      { name: "web", description: "web", rules: { routes: rule } },
    ]);
    expect(errors).toEqual([
      'plugin "web": rule "routes" reads "measure/lengths", which plugin "measure" does not publish',
    ]);
  });

  it("check the reads of a rule loaded on demand", async () => {
    const loaded: Rule = { ...reader(counts), reads: ["sizes"] };
    const lazy: LazyRule = {
      kind: "lazy",
      ruleKind: "project",
      meta,
      load: () => Promise.resolve(loaded),
      loaded: () => loaded,
    };
    await expect(loadRule("web/routes", lazy)).rejects.toThrow(
      new RuleReadsError(
        'web/routes: reads: "sizes" is not an analysis id "<plugin>/<name>", like "errors/throws"',
      ),
    );
  });

  it("refuse, as for a rule given directly, a lazy rule's read the publisher does not publish", async () => {
    const loaded: Rule = { ...reader(counts), reads: ["measure/lengths"] };
    const lazy: LazyRule = {
      kind: "lazy",
      ruleKind: "project",
      meta,
      load: () => Promise.resolve(loaded),
      loaded: () => loaded,
    };
    const config = configOf(
      [publisher(counts), { name: "web", description: "web", rules: { routes: lazy } }],
      { "web/routes": "error" },
    );
    await expect(loadRules(config)).rejects.toThrow(
      new RuleReadsError(
        'plugin "web": rule "routes" reads "measure/lengths", which plugin "measure" does not publish',
      ),
    );
  });
});
