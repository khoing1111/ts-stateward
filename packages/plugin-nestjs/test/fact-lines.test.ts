import {
  applyConfigEdit,
  check,
  factLineEdit,
  loadAllRules,
  parseConfig,
} from "@stateward/core/internal";
import type { FactChoice } from "@stateward/core/internal";
import type { CheckResult, FactNeed, Finding } from "@stateward/core";
import { errors } from "@stateward/plugin-errors";
import { beforeAll, describe, expect, it } from "vitest";
import { nestjs } from "../src/index.js";
import { fixture } from "./helpers.js";

// The "not checked" findings a `facts` line decides carry the line they need (R128); the line the
// editor and `check --fix` write for it changes the finding when the check runs again.
const RULES = ["nestjs/error-becomes-500", "nestjs/delete-returns-404"];
const CONFIG = "stateward.config.json";

beforeAll(async () => {
  await loadAllRules([errors(), nestjs()]);
});

function run(text: string): { result: CheckResult; warnings: readonly string[] } {
  const dir = fixture("error500-typeorm");
  const input: unknown = JSON.parse(text);
  if (typeof input !== "object" || input === null) throw new Error("not an object");
  const parsed = parseConfig({ ...input, plugins: [errors(), nestjs()] }, dir);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return { result: check({ config: parsed.value, cwd: dir }), warnings: parsed.value.warnings };
}

// R132: by default a package call no `facts` line states is counted apart, not "not checked";
// these tests read the per-route finding and its hint, so they ask for it.
const BASE = JSON.stringify({
  preset: "recommended",
  addons: RULES,
  rules: { "nestjs/error-becomes-500": ["error", { unstatedCalls: "not-checked" }] },
});

function unknowns(result: CheckResult): Extract<Finding, { kind: "unknown" }>[] {
  return result.findings.flatMap((one) =>
    one.kind === "unknown" && RULES.includes(one.ruleId) ? [one] : [],
  );
}

function written(need: FactNeed, choice: FactChoice): string {
  const edit = factLineEdit(CONFIG, BASE, need, choice);
  if (edit === undefined) throw new Error("no edit");
  return applyConfigEdit(BASE, edit);
}

const key = (need: FactNeed): string => `${need.module} ${need.name}`;

describe("the facts line a not-checked finding needs", () => {
  const before = (): Extract<Finding, { kind: "unknown" }>[] => unknowns(run(BASE).result);

  it("names each package call no line states, by the key the hint gives and the version that runs", () => {
    const post = before().find((one) => one.message.includes("`POST /issues`"));
    expect(post?.needs).toEqual([
      { module: "typeorm", name: "Repository.save", version: "0.3.17", states: ["rejects"] },
    ]);
    expect(before().flatMap((one) => (one.needs ?? []).map(key))).toEqual([
      "typeorm Repository.findOneByOrFail",
      "typeorm ILike",
      "typeorm Not",
      "typeorm In",
      "typeorm Repository.findBy",
      "typeorm Repository.save",
      "typeorm Repository.findOneBy",
      "typeorm Repository.remove",
      "typeorm Repository.delete",
      "typeorm Repository.delete",
    ]);
  });

  it("each line written for a need, either choice, decides that call when the check runs again", () => {
    const needs = new Map(
      before().flatMap((one) => (one.needs ?? []).map((need) => [key(need), need])),
    );
    for (const need of needs.values()) {
      for (const choice of ["nothing", "classes"] as const) {
        const after = unknowns(run(written(need, choice)).result);
        expect(after.flatMap((one) => (one.needs ?? []).map(key))).not.toContain(key(need));
      }
    }
  });

  it("decides the route with `nothing`; with a class to name, the config warns until it is replaced", () => {
    const save: FactNeed = {
      module: "typeorm",
      name: "Repository.save",
      version: "0.3.17",
      states: ["rejects"],
    };
    const nothing = run(written(save, "nothing"));
    expect(unknowns(nothing.result).map((one) => one.message)).not.toContainEqual(
      expect.stringContaining("`POST /issues`"),
    );
    expect(nothing.warnings).toEqual([]);
    const classes = run(written(save, "classes"));
    expect(classes.warnings).toEqual([
      'facts["typeorm"]["Repository.save"].rejects names `ErrorClass`, which stands for a class: replace it with the class the call rejects with, or leave the list empty when there is none',
    ]);
    expect(
      unknowns(classes.result)
        .map((one) => one.message)
        .filter((message) => message.includes("`POST /issues`")),
    ).toEqual([
      "not checked: whether `POST /issues` answers 500: what `ErrorClass` extends is not known",
    ]);
  });
});
