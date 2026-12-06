/*
 * The state model as data. A pack builds a
 * `StateModel` for one scope from the code; core reads it and nothing else. Core knows no library
 * (SW2) and never derives classes: the caller gives each variable its finite list of classes.
 *
 * This file holds types only, so the kernel (kernel.ts) can share them without importing any
 * analysis code.
 */
import type { Location } from "../types.js";

/**
 * One class of a variable's values. `one-value` classes (`true`, `null`, `""`) can be computed.
 * `empty` marks a value that holds nothing yet (`null`, `false`, `""`, `0`, `[]`), as the caller
 * says: a default of nothing may be the value a contradicting write should restore.
 */
export type StateClass = { id: string; holds: "one-value" | "many-values"; empty?: true };

/** A storage cell of the scope (D2), with its class domain (D4) in the caller's order. */
export type StateVariable = {
  id: string;
  name: string;
  declaredAt: Location;
  classes: readonly StateClass[];
};

/** The classes a write can store (D6): a non-empty subset of the domain, or any class. */
export type WrittenValue = { kind: "classes"; classes: readonly string[] } | { kind: "unknown" };

/**
 * Whether the type checker vouches for the written value. A `!`, an unchecked index or a cast can
 * store a value outside the type's classes; such a write is marked, never hidden.
 */
export type WriteTrust = { kind: "typed" } | { kind: "type-gap"; form: string };

export type StateWrite = { variable: string; value: WrittenValue; at: Location; trust: WriteTrust };

/** Where a moment runs. Effect cleanups and writes during render are ordinary moments. */
export type MomentLabel = "handler" | "effect" | "cleanup" | "render";

/**
 * How a moment's run ends: every exit ends one, a throw after a write included.
 * `run-end` is a pack-stated end of a synchronous run (core names no library function).
 */
export type MomentEnd = "return" | "throw" | "await" | "yield" | "callback" | "run-end";

/**
 * The writes of one path through one atomic run (D7). A moment writes each variable at most once;
 * when the caller lists two writes of one variable, their classes are joined (an
 * over-approximation, so the order of the list never matters).
 */
export type Moment = {
  id: string;
  label: MomentLabel;
  name: string;
  at: Location;
  writes: readonly StateWrite[];
  endsBy: MomentEnd;
};

/** The initial values (`m0`). It writes every variable; an unknown value allows several tuples. */
export type InitialMoment = { id: string; at: Location; writes: readonly StateWrite[] };

/** A condition of a guard: the variable holds one of these classes. */
export type GuardCondition = { variable: string; classes: readonly string[] };

/**
 * When a read shows its variable: always, or when every condition holds (`&&`, a ternary, an early
 * return). Any other form is `always`, which only makes two tuples look different more often.
 */
export type ReadGuard =
  { kind: "always" } | { kind: "when"; conditions: readonly GuardCondition[] };

export type StateRead = { variable: string; guard: ReadGuard; at: Location };

/** The reads the extraction gave. Without them, every contradicting write is reported. */
export type StateReads = { kind: "given"; reads: readonly StateRead[] } | { kind: "not-given" };

/**
 * Why a variable is open: someone else may write it (D11 kind 2). An open variable gets an
 * unknown moment that writes any of its classes, at any time.
 */
export type OpenReason =
  "setter-handed-out" | "value-escapes" | "value-mutated" | "updater" | "unlisted-reference";

export type OpenVariable = { variable: string; reason: OpenReason; at: Location };

/**
 * One write the reference ledger found. Each must be a write of the initial moment or a moment,
 * or be replaced (`overriddenBy`) by another write of the same variable later in its run, which
 * in turn is a write of a moment or replaced.
 */
export type WriteSite = { variable: string; at: Location; overriddenBy?: Location };

/** One scope's state (D1 to D12), as the extraction produced it. */
export type StateModel = {
  scope: string;
  variables: readonly StateVariable[];
  initial: InitialMoment;
  moments: readonly Moment[];
  reads: StateReads;
  open: readonly OpenVariable[];
  writeSites: readonly WriteSite[];
};

export type StateModelOptions = {
  /** The largest number of type-allowed tuples a group may have; over it, "not checked". */
  maxCombinations?: number;
  /** How many suggestions to return, 1 to 3. */
  suggestions?: number;
};

/** A tuple: one class id per variable of its group, in the group's declaration order. */
export type StateTuple = readonly string[];

export type Dependency = {
  from: string;
  to: string;
  table: readonly { from: string; to: string }[];
};

/** Every tuple has `a = aRest` or `b = bRest`; both leave; the rest pair is reachable. */
export type Exclusion = { a: string; aRest: string; b: string; bRest: string };

export type Relations = {
  /** Type-allowed tuples outside the set the relations are read on. */
  outside: readonly StateTuple[];
  constants: readonly { variable: string; class: string }[];
  dependencies: readonly Dependency[];
  exclusions: readonly Exclusion[];
  /** Pairs whose combinations are the product of each one's classes. */
  independent: readonly { a: string; b: string }[];
};

/**
 * A moment whose result leaves the settled set, with its repair: the one settled tuple that fits
 * what it writes (D12). `looks` says whether every read shows the same in its result and
 * in the repair.
 */
export type ContradictingWrite = {
  moment: string;
  at: Location;
  from: StateTuple;
  to: StateTuple;
  repair: StateTuple;
  looks: "same" | "reads-not-given";
};

/** Which set the relations and candidates read (R8). */
export type Basis =
  | {
      set: "reachable";
      why:
        | { kind: "no-contradicting-write" }
        | { kind: "no-repair"; moment: string }
        | { kind: "repair-shows-differently"; moment: string; read: Location };
    }
  | { set: "settled"; tuples: readonly StateTuple[]; contradicting: readonly ContradictingWrite[] };

/**
 * One case of a candidate's new type. A variable is a field (the case stores its class) or is
 * computed (one class, which must hold one value). Together they are the readers that keep
 * the old names (P2, P3).
 */
export type CandidateCase = {
  name: string;
  fields: readonly { variable: string; classes: readonly string[] }[];
  computed: readonly { variable: string; class: string }[];
};

/**
 * The new type for `variables` and the map from the set's tuples (restricted to `variables`) to
 * its cases (P1). `initial` lists the cases of the initial tuples (P0).
 */
export type CandidateTable = {
  variables: readonly string[];
  cases: readonly CandidateCase[];
  encoding: readonly { tuple: StateTuple; case: string }[];
  initial: readonly string[];
};

/** Smaller is better on each count. */
export type CandidateCost = {
  behaviourChanges: number;
  unreachableLeft: number;
  sitesEdited: number;
  typeSize: number;
};

/**
 * What a candidate claims: the new state holds the same combinations as the set it was built on
 *. `changes` lists the moments whose behaviour changes (P4): the contradicting writes.
 */
type CandidateCommon = {
  claim: "same-combinations";
  changes: readonly { moment: string; at: Location }[];
  cost: CandidateCost;
};

export type Candidate =
  | (CandidateCommon & { kind: "derive"; variable: string; from: string; table: CandidateTable })
  | (CandidateCommon & {
      kind: "nullable";
      flag: string;
      nullWhen: string;
      data: string;
      table: CandidateTable;
    })
  | (CandidateCommon & { kind: "union"; table: CandidateTable })
  | (CandidateCommon & { kind: "keep" });

export type CheckedGroup = {
  kind: "checked";
  variables: readonly string[];
  /** The reachable set `R` (D9), sorted. */
  reachable: readonly StateTuple[];
  /** Type-allowed tuples outside `R`: never observed when the model is complete (T1). */
  unreachable: readonly StateTuple[];
  basis: Basis;
  relations: Relations;
  /** Ranked, at most `suggestions`; empty when nothing is outside the set and nothing contradicts. */
  suggestions: readonly Candidate[];
};

export type NotCheckedGroup = {
  kind: "not-checked";
  variables: readonly string[];
  reason: { kind: "over-cap"; combinations: number; cap: number };
};

export type GroupResult = CheckedGroup | NotCheckedGroup;

export type StateAnalysis =
  | { kind: "analyzed"; scope: string; groups: readonly GroupResult[] }
  | { kind: "invalid-model"; scope: string; problems: readonly string[] };

/** One group's evidence for the kernel (kernel.ts), in a form checked without the analysis. */
export type CertificateMoment = {
  id: string;
  label: MomentLabel | "initial" | "unknown";
  name: string;
  at: Location;
  endsBy: MomentEnd | "anytime";
  writes: readonly StateWrite[];
};

export type CertificateRelations = {
  outside: readonly StateTuple[];
  dependencies: readonly Dependency[];
  exclusions: readonly Exclusion[];
};

export type CertificateClaim =
  | { set: "reachable"; relations: CertificateRelations }
  | {
      set: "settled";
      relations: CertificateRelations;
      contradicting: readonly { moment: string; repair: StateTuple }[];
    };

export type Certificate = {
  format: 1;
  scope: string;
  variables: readonly StateVariable[];
  initial: CertificateMoment;
  moments: readonly CertificateMoment[];
  writeSites: readonly WriteSite[];
  open: readonly OpenVariable[];
  reads: StateReads;
  tuples: readonly StateTuple[];
  claim: CertificateClaim;
  candidate: Candidate | { kind: "none" };
};

export type KernelCheck = "shape" | "coverage" | "fixpoint" | "repair" | "claim" | "candidate";
export type KernelFailure = { check: KernelCheck; detail: string };
export type KernelResult =
  { kind: "accepted" } | { kind: "rejected"; failures: readonly KernelFailure[] };

/** What the kernel checks one candidate against (`checkCandidateTable`). */
export type CandidateInput = {
  variables: readonly StateVariable[];
  tuples: readonly StateTuple[];
  initial: readonly StateTuple[];
  contradicting: readonly string[];
  candidate: Candidate;
};
