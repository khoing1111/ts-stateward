import type { Plugin, PluginAnalysis } from "./types.js";

/*
 * Analyses a pack publishes for the project rules of any pack: the names a
 * plugin may give one, the ids a rule reads one by, and where a read id leads in the config.
 */

/** An analysis's name: kebab-case, like a rule's key (`throws`). */
export const ANALYSIS_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/** An analysis's id as a rule reads it: `"<plugin>/<name>"` (`errors/throws`). */
const ANALYSIS_ID = /^[^/\s]+\/[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/**
 * What is wrong with a project rule's `reads`, as the end of a message, or undefined when it is
 * absent or a list of analysis ids.
 */
export function readsProblem(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    return `reads must be a list of analysis ids, like ["errors/throws"]`;
  }
  for (const item of value) {
    if (typeof item !== "string" || !ANALYSIS_ID.test(item)) {
      return `reads: ${JSON.stringify(item)} is not an analysis id "<plugin>/<name>", like "errors/throws"`;
    }
  }
  return undefined;
}

/** Where a read id leads: the analysis, or why the rule cannot have it. */
export type ReadTarget =
  | { readonly kind: "found"; readonly plugin: string; readonly analysis: PluginAnalysis }
  /** The publisher is not in the config's plugins. */
  | { readonly kind: "no-plugin"; readonly plugin: string }
  /** The publisher is there but publishes no analysis by that name (an older version of it). */
  | { readonly kind: "no-analysis"; readonly plugin: string; readonly name: string };

/** Finds the analysis `id` names among the config's plugins. */
export function readTarget(plugins: readonly Plugin[], id: string): ReadTarget {
  const slash = id.indexOf("/");
  const pluginName = id.slice(0, slash);
  const name = id.slice(slash + 1);
  const plugin = plugins.find((one) => one.name === pluginName);
  if (plugin === undefined) return { kind: "no-plugin", plugin: pluginName };
  const analyses = plugin.analyses;
  const analysis =
    analyses !== undefined && Object.hasOwn(analyses, name) ? analyses[name] : undefined;
  return analysis === undefined
    ? { kind: "no-analysis", plugin: pluginName, name }
    : { kind: "found", plugin: pluginName, analysis };
}

/** A rule that reads an analysis the config cannot give it: the "not checked" finding's text. */
export function missingAnalysis(
  ruleId: string,
  id: string,
  target: Exclude<ReadTarget, { kind: "found" }>,
): { message: string; hint: string } {
  if (target.kind === "no-plugin") {
    return {
      message: `not checked: \`${ruleId}\` reads \`${id}\`, and the \`${target.plugin}\` pack is not in \`plugins\``,
      hint: `add \`${target.plugin}()\` to \`plugins\``,
    };
  }
  return {
    message: `not checked: \`${ruleId}\` reads \`${id}\`, which the \`${target.plugin}\` pack in \`plugins\` does not publish`,
    hint: `update the \`${target.plugin}\` pack to a version that publishes \`${target.name}\``,
  };
}

/** The config error for a rule that reads an analysis its loaded publisher does not publish. */
export function unpublishedRead(
  plugin: string,
  key: string,
  id: string,
  publisher: string,
): string {
  return `plugin "${plugin}": rule "${key}" reads "${id}", which plugin "${publisher}" does not publish`;
}
