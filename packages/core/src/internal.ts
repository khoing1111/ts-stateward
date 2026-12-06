// For stateward's own packages (the CLI, the language server, the editor extension and the
// repository's scripts), not for rule packs: no promise of stability between versions
//. It holds the public API too, so one import is enough.
export * from "./index.js";
export { isMaxMemory, isPreset, MIN_MAX_MEMORY } from "./config.js";
export {
  FACT_CHOICES,
  applyConfigEdit,
  factChoiceTitle,
  factLineEdit,
  factLineFixes,
  factValueText,
} from "./fact-lines.js";
export type { ConfigEdit, FactChoice, FactLineFix } from "./fact-lines.js";
export { PLACEHOLDER_CLASS } from "./package-facts.js";
export {
  CONFIG_FILE_NAMES,
  CONFIG_FILE_PATTERN,
  DEFAULT_CONFIG_FILE,
  DEFAULT_PRESET,
  PRESETS,
  RULE_TIERS,
  orList,
} from "./vocabulary.js";
export {
  RuleDeclarationError,
  RuleLoadError,
  RuleNotLoadedError,
  RuleReadsError,
  loadAllRules,
  loadRules,
} from "./lazy.js";
export { addonNames, groupIds, ruleIds, ruleIsOn, ruleSetting } from "./severity.js";
export { displayPath, slashed } from "./display-path.js";
export type { PathModule } from "./display-path.js";
export { matchingOverrides } from "./overrides.js";
export { ROLLOUT_FILE, RolloutError, readRollout, rolloutFile, writeRollout } from "./rollout.js";
export {
  BASELINE_FILE,
  BaselineError,
  applyBaseline,
  baselineFile,
  baselineOf,
  fingerprintOf,
  mergeBaseline,
  readBaseline,
  sizeOf,
  writeBaseline,
} from "./baseline.js";
export type { Baseline, BaselineEntry, BaselineView, FingerprintContext } from "./baseline.js";
export { advance, buildPlan, describeNotChecked, describeTurnOn, isClean } from "./plan.js";
export type { Advance, Plan, PlanRow } from "./plan.js";
export {
  findConfigFile,
  findConfigUpward,
  loadConfig,
  loadConfigFile,
  reloadsLocalImports,
} from "./config-file.js";
export {
  LOOSE_NULLS_FIX,
  MAX_FINDINGS_PER_RULE_PER_FILE,
  STRICT_NULLS_REMEDY,
  activeRuleIds,
  compareFindings,
  explain,
  limitFindings,
} from "./engine.js";
export type { CheckerSlicing, CheckProgress } from "./engine.js";
export { SLICE_MS } from "./checker.js";
export { counted, describeStatus, guaranteeAt, proveGuarantees } from "./guarantees.js";
export { STATED_RULE_ID } from "./stated.js";
export type { GuaranteeProof, GuaranteeStatus, IgnoredProblem, ProofInputs } from "./guarantees.js";
export type { LongestStep, SliceOptions, SlicedCheck } from "./checker.js";
export { IGNORE_FIX_TITLE, IGNORE_RULE_ID, ignoreFix } from "./ignores.js";
export { CACHE_FORMAT, emptyCache, parseSnapshot, toSnapshot } from "./cache.js";
export type { CacheSnapshot, ResultCache } from "./cache.js";
export { stronglyConnectedComponents } from "./graph.js";
export { computeImplementationId, configLocalImports, implementationId } from "./implementation.js";
export { statewardVersion } from "./disk-cache.js";
export {
  NothingToCheckError,
  TsconfigError,
  TypeScriptLibMissingError,
  missingDefaultLib,
  toTypeScriptPath,
  tsconfigDirectory,
} from "./backend/typescript6.js";
export { createTimingRecorder } from "./timing.js";
export { processHeap } from "./heap-guard.js";
export type { HeapReader } from "./heap-guard.js";
export {
  DEFAULT_RESTARTS,
  HEAP_GUARD,
  MAX_RESTARTS,
  isRestarts,
  parseSlicesText,
  parseRestartsText,
  renewEveryFiles,
  renewalAsk,
  strategyOfSetting,
} from "./checker-strategy.js";
export type {
  CheckerSetting,
  CheckerStrategy,
  GuardRenewal,
  RenewalAsk,
  RenewalPolicy,
  RenewalQuestion,
} from "./checker-strategy.js";
export type { CheckerChoice } from "./checker.js";
export { cacheEntries, dropLeastRecentlyUsed, limitBytes, markUsed } from "./disk-limits.js";
export {
  CACHE_SUBDIR,
  PROJECT_CACHE_DIR,
  RESULTS_CACHE_DEFAULT_MB,
  cleanResultsCache,
  defaultCacheDir,
  userCacheDir,
  openDiskCache,
  resultsCacheLimit,
  resultsCacheStats,
} from "./disk-cache.js";
export type { DiskCache, ResultsCacheStats, SaveOutcome } from "./disk-cache.js";
export { journalProgress } from "./journal.js";
export type { CacheEntry } from "./disk-limits.js";
export type { RuleCost, RunTiming, TimingRecorder } from "./timing.js";
export { hintLines, hintWithoutExamples, laidOutHint } from "./hint-lines.js";
export type { HintLine } from "./hint-lines.js";
export {
  MemoryBudgetError,
  TIGHT_MEMORY,
  TightMemoryDeclined,
  describePlan,
  describeTight,
  planMemory,
  tightMemory,
} from "./memory-plan.js";
export type { MemoryPlan, ProjectPlan, TightMemory } from "./memory-plan.js";
export type { MemoryBudget } from "./checker.js";
