import { readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { definePlugin, type FileContext, type Rule } from "@stateward/core";
import { checkFixture, ruleCode } from "@stateward/core/testing";
import ts from "@stateward/core/typescript";
import { ownership } from "../src/index.js";
import { fixture } from "./helpers.js";

const FIXTURES = fixture("");

/** Every fixture project of the pack: each folder with a tsconfig.json. */
function projects(dir: string): string[] {
  if (existsSync(path.join(dir, "tsconfig.json"))) return [dir];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => projects(path.join(dir, entry.name)))
    .sort();
}

type Asked = Map<ts.Node, number>;

/**
 * The pack with `state-written-outside-owner`'s summaries recorded per file, and how many times a
 * symbol was asked for each identifier while summarizing.
 */
function recording(): {
  plugin: ReturnType<typeof definePlugin>;
  summaries: Map<string, string>;
  asked: Asked;
} {
  const summaries = new Map<string, string>();
  const asked: Asked = new Map();
  const rule = ruleCode(ownership(), "state-written-outside-owner");
  if (rule.kind !== "project") throw new TypeError("state-written-outside-owner is a project rule");
  const wrapped: Rule = {
    ...rule,
    summarize(ctx: FileContext) {
      const types = new Proxy(ctx.types, {
        get(target, key, receiver) {
          const value: unknown = Reflect.get(target, key, receiver);
          if (key !== "symbolAt" || typeof value !== "function") return value;
          return (node: ts.Node) => {
            if (ts.isIdentifier(node)) asked.set(node, (asked.get(node) ?? 0) + 1);
            return target.symbolAt(node);
          };
        },
      });
      const marks: unknown[] = [];
      const summary = rule.summarize({
        ...ctx,
        types,
        read(ref, outcome) {
          marks.push({ ref: ref.id, start: ref.location.start, outcome });
          ctx.read(ref, outcome);
        },
      });
      summaries.set(ctx.file, JSON.stringify({ summary: summary ?? null, marks }));
      return summary;
    },
  };
  const plugin = definePlugin({
    name: "ownership",
    description: "ownership, its summaries recorded",
    rules: { "state-written-outside-owner": wrapped },
  });
  return { plugin, summaries, asked };
}

describe("ownership/state-written-outside-owner: one index of identifiers per file", () => {
  it("summarizes every fixture as before", async () => {
    const all: Record<string, unknown> = {};
    for (const dir of projects(FIXTURES)) {
      const { plugin, summaries } = recording();
      checkFixture(dir, [plugin]);
      for (const [file, summary] of [...summaries].sort(([a], [b]) => (a < b ? -1 : 1))) {
        all[path.relative(FIXTURES, file).split(path.sep).join("/")] = JSON.parse(summary);
      }
    }
    // Paths relative to the fixtures, so the snapshot is the same on every machine.
    const text = JSON.stringify(all, null, 2).split(FIXTURES).join("<fixtures>/");
    await expect(`${text}\n`).toMatchFileSnapshot("./__snapshots__/summary-index.json");
  });

  it("asks for an identifier's symbol once, however many enclosing functions name the same parameter", () => {
    const { plugin, asked } = recording();
    checkFixture(fixture("summary-index"), [plugin]);
    const value = [...asked].filter(
      ([node]) =>
        ts.isIdentifier(node) &&
        node.text === "value" &&
        node.getSourceFile().fileName.endsWith("/deep.ts"),
    );
    expect(value.length).toBe(7);
    expect(
      value
        .filter(([, count]) => count > 1)
        .map(([node, count]) => `${String(node.getStart())}: ${String(count)}`),
    ).toEqual([]);
  });
});
