// The plugin API: what a rule pack, built in or a team's own, may use. Everything else in core is for stateward's own
// packages and lives in `@stateward/core/internal`; test/public-api.test.ts lists these names, so a change
// here is a deliberate one.
export { defaults, defineConfig, parseConfig } from "./config.js";
export { matchesFile, matchesName, option } from "./options.js";
export type { ConfigOptionsOf, GroupConfigsOf, RuleConfigsOf } from "./options.js";
export { defineRule, definePlugin } from "./define.js";
// The id of a stated declaration, which `StatedGuarantee.declaration` and `Finding.guarantees` name.
export { declarationId } from "./stated.js";
export { lazyRule, moduleLoader } from "./lazy.js";
export type { ModuleLoader } from "./lazy.js";
// Running a check from code: what the testing helper (`@stateward/core/testing`) is built on.
export { check, createChecker } from "./checker.js";
export type { CheckInput, Checker } from "./checker.js";
// Helpers for project rules that follow calls across files.
export { createPropagationMemo, propagate } from "./graph.js";
export type { Propagation, PropagationMemo } from "./graph.js";
// The engine's hash of a summary it handed out: a solver's memo can key by it.
export { summaryHash } from "./cache.js";
export { highestUncovered, shortestPath } from "./tree.js";
export type { TreeEdge, Uncovered, WalkDown } from "./tree.js";
// The release trait: where a call's result is stated to need releasing (type, facts).
export {
  describeRelease,
  describeTraitSource,
  releaseCandidates,
  releaseTraitOf,
} from "./release.js";
// How a class is named across packs: the project's symbol id, `builtin:<Name>` for the platform,
// `package:<name>#<Class>` for a package, and the package a declaration belongs to.
export { classIdOf, declaredPackageOf, isPlatformDeclaration, packageNameOf } from "./class-id.js";
// Facts about packages: the config's and the shipped lines, and the promises they say never reject.
export {
  callFactOf,
  declarationFactOf,
  factKeyOf,
  factLineOf,
  factLineText,
  factKeyText,
  factNeedOf,
  factSideOf,
  neededSides,
  pathOf,
  neverRejectsFactOf,
  reportWithheld,
  withheldFactOf,
  WILDCARD,
} from "./package-facts.js";
// What a rule could not read, as a typed result that becomes a "not checked" finding: the
// bounded follow and the package version reader return it instead of a pass or a guess.
export {
  followBounded,
  packageVersionOf,
  unread,
  unreadFinding,
  versionMajor,
  versionSatisfies,
} from "./unread.js";
export type { FollowStep, Followed, PackageVersionRead, Unread } from "./unread.js";
// The platform calls that do not throw: the closed list the proofs share.
export { codeOnOneLine } from "./code-text.js";
export { offByDefaultText } from "./off-by-default.js";
export { isSafePlatformCall, iteratesPlainly } from "./safe-calls.js";
export type { FactContext, PackageFact } from "./package-facts.js";
export type { ReleaseCandidate, ReleaseTrait, ReleaseWay } from "./release.js";
export type {
  Analyses,
  AnalysisContext,
  BooleanOption,
  CheckNotes,
  CheckResult,
  Config,
  ConfigOverride,
  CoveredNoun,
  DecoratorMetadata,
  CoveredPlace,
  EditorAction,
  EditorContributions,
  EditorHint,
  ExtendedConfig,
  FileContext,
  FactKey,
  FactModule,
  FactNeed,
  FactSide,
  FactSource,
  FactTarget,
  FileRule,
  Finding,
  UnnamedFact,
  UnstatedPlace,
  FunctionFacts,
  LibraryTypes,
  LibraryUse,
  MissingTypes,
  PackageFactsConfig,
  PackageFactsInput,
  PackageFactsTable,
  VerifiedFacts,
  WithheldFacts,
  Fix,
  FixForm,
  FixReview,
  FixSetReview,
  FixVerdict,
  FlowKind,
  FlowVia,
  RejectedFix,
  GroupIdOf,
  HiddenFindings,
  IgnoreOptions,
  IgnoredFinding,
  Json,
  Ledger,
  LedgerMark,
  LedgerRef,
  Literal,
  BuiltinType,
  OffByDefault,
  NarrowedMembers,
  SignalParameter,
  StatedDeclaration,
  StatedGuarantee,
  StatedReference,
  UncheckedPlace,
  TraitSource,
  ReleaseFact,
  NoOptions,
  NumberOption,
  OptionSpec,
  RecordOption,
  SeveritiesOption,
  SeverityMap,
  StringListRecord,
  OptionSpecs,
  OptionValue,
  OptionValueOf,
  Options,
  OptionsOf,
  NarrowingTest,
  OverrideOf,
  Location,
  MetadataType,
  GenericBase,
  InstanceClasses,
  TypeArgument,
  PropertyTypeText,
  ParseResult,
  Plugin,
  PluginAnalysis,
  PluginOf,
  PluginsOf,
  Preset,
  ProjectContext,
  ProjectRule,
  RelatedLocation,
  ReadOutcome,
  ReferenceForm,
  ReportInput,
  ReportOutput,
  ReportPlace,
  ReportProblem,
  LazyRule,
  PluginReport,
  PluginRule,
  Rule,
  RuleConfig,
  RuleDeclaration,
  RuleIdOf,
  RuleInfo,
  RuleMeta,
  RuleProves,
  RuleSelection,
  RuleSetting,
  RuleTier,
  Severity,
  StringOption,
  StringsOption,
  SymbolRef,
  AliasRef,
  TextEdit,
  TokenType,
  TypeQueries,
  TypeShape,
  TypeShapeProperty,
  UnknownsSetting,
  UserConfig,
} from "./types.js";
// The state model: a scope's state as variables, classes and moments; the
// reachable set, its relations and ranked candidates; and the certificate a small kernel re-checks.
// Library-free: a pack builds the model from the code.
export { analyzeStateModel, STATE_MODEL_DEFAULTS } from "./state-model/analyze.js";
export { buildCertificate } from "./state-model/certificate.js";
export { checkCandidateTable, checkCertificate } from "./state-model/kernel.js";

export type {
  CandidateInput,
  Certificate,
  CertificateClaim,
  CertificateMoment,
  CertificateRelations,
  KernelCheck,
  KernelFailure,
  KernelResult,
  Basis,
  Candidate,
  CandidateCase,
  CandidateCost,
  CandidateTable,
  CheckedGroup,
  ContradictingWrite,
  Dependency,
  Exclusion,
  GroupResult,
  GuardCondition,
  InitialMoment,
  Moment,
  MomentEnd,
  MomentLabel,
  NotCheckedGroup,
  OpenReason,
  OpenVariable,
  ReadGuard,
  Relations,
  StateAnalysis,
  StateClass,
  StateModel,
  StateModelOptions,
  StateRead,
  StateReads,
  StateTuple,
  StateVariable,
  StateWrite,
  WriteSite,
  WriteTrust,
  WrittenValue,
} from "./state-model/types.js";
// `// stateward-check <rule>` above a declaration: a rule that reads only marked code asks here.
export { checkedRulesAt } from "./ignores.js";
export type { ValueKind } from "./types.js";
