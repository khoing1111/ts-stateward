export { errors } from "./plugin.js";
export { decidingFacts } from "./inference/needs.js";
export type { DecidingFacts } from "./inference/needs.js";
export type { ThrowsSummary } from "./inference/summary.js";
export type {
  ClassInfo,
  FunctionThrows,
  ThrowsAnalysis,
  ThrowsUnknown,
  ThrownClass,
  ThrowOrigin,
  ThrownErrors,
  UnknownFact,
} from "./inference/analysis.js";
export type { ReactSummary } from "./react/boundaries.js";
export type { TreeSummary } from "./react/tree.js";
export type { MustHandleSummary } from "./must-handle-error.js";
