import type {
  Analyses,
  EditorContributions,
  FileRule,
  Json,
  NoOptions,
  OptionSpecs,
  PackageFactsConfig,
  PluginAnalysis,
  PluginOf,
  ProjectRule,
  PluginReport,
  PluginRule,
  Rule,
  VerifiedFacts,
} from "./types.js";

/**
 * Identity helpers: they return what they are given, so TypeScript can infer the rule's options
 * from `meta.options` and type `ctx.options` in `check`. A rule without `meta.options` takes no
 * options, and a config that gives it some does not compile.
 */
export function defineRule<S extends OptionSpecs = NoOptions, G extends string = string>(
  rule: FileRule<S, G>,
): FileRule<S, G>;
export function defineRule<
  Summary extends Json,
  S extends OptionSpecs = NoOptions,
  G extends string = string,
  A extends Analyses = Analyses,
>(rule: ProjectRule<Summary, S, G, A>): ProjectRule<Summary, S, G, A>;
export function defineRule(rule: Rule): Rule {
  return rule;
}

/** Keeps the plugin's name, rule keys and rule groups as literal types, so config rule and group ids can be completed. */
export function definePlugin<
  const N extends string,
  const R extends Readonly<Record<string, PluginRule>>,
>(plugin: {
  name: N;
  description: string;
  rules: R;
  editor?: EditorContributions;
  facts?: PackageFactsConfig;
  factsVerified?: Readonly<Record<string, VerifiedFacts>>;
  reports?: Readonly<Record<string, PluginReport>>;
  analyses?: Readonly<Record<string, PluginAnalysis>>;
  defaultExclude?: readonly string[];
  renamed?: Readonly<Record<string, string>>;
  removed?: readonly string[];
}): PluginOf<N, R> {
  return plugin;
}
