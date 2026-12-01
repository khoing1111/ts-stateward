import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "@stateward/core/typescript";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createChecker, parseConfig } from "@stateward/core";
import type { Config, OptionSpecs, Plugin, ProjectRule } from "@stateward/core";
import { errors } from "../src/index.js";
import type { ThrowsAnalysis, ThrownErrors } from "../src/index.js";

/*
 * `errors/throws` read by a rule of another pack: the rule names each exported
 * `handler…` function and reports what the analysis says it throws and rejects with.
 */

let dir = "";
const file = (name: string): string => path.join(dir, name);

const REPO = `import { NotFound } from "./errors";
export function find(id: string): string {
  if (id === "") throw new NotFound();
  return id;
}
`;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "stateward-throws-analysis-"));
  writeFileSync(
    file("tsconfig.json"),
    JSON.stringify({
      compilerOptions: { strict: true, noEmit: true, types: [] },
      files: ["errors.ts", "repo.ts", "routes.ts"],
    }),
  );
  writeFileSync(file("errors.ts"), "export class NotFound extends Error {}\n");
  writeFileSync(file("repo.ts"), REPO);
  writeFileSync(
    file("routes.ts"),
    `import { find } from "./repo";
export function handlerGet(id: string): string {
  return find(id);
}
export async function handlerLoad(): Promise<void> {
  await Promise.resolve();
  throw new TypeError("no");
}
`,
  );
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A set's classes as `a, b?`: `?` after a class that may have been handled. */
function listed(set: ThrownErrors): string {
  const ids = set.classes.map((one) => (one.certain ? one.id : `${one.id}?`));
  return ids.join(", ") || "nothing";
}

/** How often the reading rule ran, and the analysis it last read. */
type Checked = { count: number; last?: ThrowsAnalysis };

/** Each handler of a file: its name, its symbol id and where its name is. */
type Handlers = readonly { readonly name: string; readonly id: string; readonly start: number }[];

function routes(checked: Checked): ProjectRule {
  const rule: ProjectRule<Handlers, OptionSpecs, string, { "errors/throws": ThrowsAnalysis }> = {
    kind: "project",
    meta: {
      description: "Shows what each handler throws.",
      defaultSeverity: "warning",
      tier: "core",
      group: "routes",
      explain: "Shows what each handler throws.",
    },
    reads: ["errors/throws"],
    summarize(ctx) {
      return ctx.sourceFile.statements.flatMap((statement) => {
        if (!ts.isFunctionDeclaration(statement) || statement.name === undefined) return [];
        const name = statement.name.text;
        const symbol = ctx.types.symbolAt(statement.name);
        if (!name.startsWith("handler") || symbol === undefined) return [];
        return [{ name, id: symbol.id, start: statement.name.getStart() }];
      });
    },
    check(summaries, ctx) {
      checked.count++;
      checked.last = ctx.analyses["errors/throws"];
      const { functions } = checked.last;
      for (const [summarized, handlers] of summaries) {
        for (const handler of handlers) {
          const found = functions[handler.id];
          const said =
            found === undefined
              ? "not in the analysis"
              : `throws ${listed(found.throws)}; rejects ${listed(found.rejects)}`;
          ctx.report({
            message: `${handler.name} ${said}`,
            hint: "h",
            location: { file: summarized, start: handler.start, end: handler.start },
          });
        }
      }
    },
  };
  return rule;
}

function web(checked: Checked): Plugin {
  return { name: "web", description: "web", rules: { routes: routes(checked) } };
}

function configOf(plugins: readonly Plugin[]): Config {
  // No preset: every rule of the errors pack is off; only the reading rule is on.
  const parsed = parseConfig({ plugins, rules: { "web/routes": "warning" } }, dir);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.value;
}

const messages = (result: { findings: readonly { message: string }[] }): string[] =>
  result.findings.map((finding) => finding.message);

describe("the errors/throws analysis", () => {
  it("gives a rule of another pack what each function throws, with the errors rules off", () => {
    const checked = { count: 0 };
    const result = createChecker({ config: configOf([errors(), web(checked)]), cwd: dir }).check();
    expect(messages(result)).toEqual([
      expect.stringMatching(/^handlerGet throws [^,;]*#NotFound; rejects nothing$/),
      "handlerLoad throws nothing; rejects builtin:TypeError",
    ]);
  });

  it("checks the rule again when a function it calls changes what it throws", () => {
    const checked = { count: 0 };
    const checker = createChecker({ config: configOf([errors(), web(checked)]), cwd: dir });
    checker.check();
    expect(checked.count).toBe(1);

    // A comment after the code: nothing the analysis gives changes.
    checker.check(new Map([[file("repo.ts"), `${REPO}// unchanged\n`]]));
    expect(checked.count).toBe(1);

    const changed = checker.check(
      new Map([[file("repo.ts"), REPO.replace("new NotFound()", "new RangeError()")]]),
    );
    expect(checked.count).toBe(2);
    expect(messages(changed)[0]).toBe("handlerGet throws builtin:RangeError; rejects nothing");
  });

  it("is not there without the errors pack: the rule says it is not checked", () => {
    const checked = { count: 0 };
    const result = createChecker({ config: configOf([web(checked)]), cwd: dir }).check();
    expect(result.findings).toEqual([
      expect.objectContaining({
        kind: "unknown",
        ruleId: "web/routes",
        message:
          "not checked: `web/routes` reads `errors/throws`, and the `errors` pack is not in `plugins`",
        hint: "add `errors()` to `plugins`",
      }),
    ]);
    expect(checked.count).toBe(0);
  });

  it("keeps whether a class surely reaches the caller, and every class's parent", () => {
    writeFileSync(
      file("errors.ts"),
      `export class HttpError extends Error {}
export class NotFound extends HttpError {}
`,
    );
    writeFileSync(
      file("routes.ts"),
      `import { NotFound } from "./errors";
import { find } from "./repo";
export function handlerSafe(id: string): string {
  try {
    return find(id);
  } catch (error) {
    // Handled only for some ids: NotFound may still reach the caller, or not.
    if (error instanceof NotFound && id !== "home") return "";
    throw error;
  }
}
`,
    );
    const checked: Checked = { count: 0 };
    const result = createChecker({ config: configOf([errors(), web(checked)]), cwd: dir }).check();
    expect(messages(result)).toEqual([
      expect.stringMatching(/^handlerSafe throws [^,;]*#NotFound\?; rejects nothing$/),
    ]);
    // A class of the project is named by its file: `errors.ts#HttpError` is shown as `#HttpError`.
    const local = (id: string | null): string | null => id?.replace(/^[^#]*#/, "#") ?? null;
    const classes = Object.entries(checked.last?.classes ?? {}).map(([id, info]) => [
      local(id),
      info.name,
      local(info.parent),
      info.open,
    ]);
    expect(classes).toEqual([
      ["builtin:Error", "Error", null, false],
      ["#HttpError", "HttpError", "builtin:Error", false],
      ["#NotFound", "NotFound", "#HttpError", false],
    ]);
  });

  it("does not count a `throw` no value reaches: an exhaustive switch's default, a covering if chain, a value narrowed to never", () => {
    writeFileSync(
      file("routes.ts"),
      `type Plan = "free" | "team";
enum Region { Eu = "eu", Us = "us" }
export function handlerSwitch(plan: Plan): number {
  switch (plan) {
    case "free":
      return 1;
    case "team":
      return 10;
    default:
      throw new Error("unknown plan");
  }
}
export function handlerChain(region: Region): string {
  if (region === Region.Eu) return "eu";
  if (region === Region.Us) return "us";
  throw new Error("unknown region");
}
export function handlerNever(plan: Plan): number {
  if (plan === "free") return 1;
  if (plan === "team") return 2;
  const left: never = plan;
  throw new Error(\`unknown \${String(left)}\`);
}
export function handlerPartial(plan: Plan | "pro"): number {
  switch (plan) {
    case "free":
      return 1;
    case "team":
      return 10;
    default:
      throw new RangeError("unknown plan");
  }
}
export function handlerFallsThrough(plan: Plan): number {
  switch (plan) {
    case "free":
      return 1;
    case "team":
    default:
      throw new RangeError("not on this plan");
  }
}
`,
    );
    const result = createChecker({
      config: configOf([errors(), web({ count: 0 })]),
      cwd: dir,
    }).check();
    expect(messages(result)).toEqual([
      "handlerSwitch throws nothing; rejects nothing",
      "handlerChain throws nothing; rejects nothing",
      "handlerNever throws nothing; rejects nothing",
      "handlerPartial throws builtin:RangeError; rejects nothing",
      "handlerFallsThrough throws builtin:RangeError; rejects nothing",
    ]);
  });

  it("gives where each class is made: the `throw` in the deepest function, or the throwing call", () => {
    writeFileSync(
      file("routes.ts"),
      `import { find } from "./repo";
export function handlerGet(id: string): string {
  return find(id);
}
export function handlerParse(text: string): unknown {
  return JSON.parse(text);
}
`,
    );
    const checked: Checked = { count: 0 };
    createChecker({ config: configOf([errors(), web(checked)]), cwd: dir }).check();
    const functions = Object.values(checked.last?.functions ?? {});
    const origins = functions
      .filter((one) => one.name.startsWith("handler"))
      .flatMap((one) =>
        one.throws.classes.map((thrown) => {
          const origin = thrown.origin;
          if (origin === undefined) return [one.name, "none"];
          const source = origin.location.file === file("repo.ts") ? REPO : "";
          return [
            one.name,
            origin.kind,
            path.basename(origin.location.file),
            origin.kind === "call"
              ? origin.text
              : source.slice(origin.location.start, origin.location.end),
          ];
        }),
      );
    expect(origins).toEqual([
      ["handlerGet", "throw", "repo.ts", "new NotFound()"],
      ["handlerParse", "call", "routes.ts", "JSON.parse"],
    ]);
  });

  it("is published by the pack as errors/throws", () => {
    expect(Object.keys(errors().analyses ?? {})).toEqual(["throws"]);
  });
});
