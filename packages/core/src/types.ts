import type { CheckerSetting } from "./checker-strategy.js";
import type ts from "typescript";
import type { GroupConfigsOf, RuleConfigsOf } from "./options.js";
import type { PRESETS, RULE_TIERS } from "./vocabulary.js";

export type Severity = "error" | "warning" | "info";
export type RuleSetting = Severity | "off";

/** A span in a file. Offsets are 0-based UTF-16 offsets; `file` is absolute. */
export type Location = { file: string; start: number; end: number };
export type RelatedLocation = { location: Location; message: string };
export type TextEdit = { location: Location; newText: string };
/**
 * A quick fix. `safe` (default false) says the fix can be applied without review: it cannot change
 * behaviour or types anywhere else, so `stateward check --fix` applies it. Every other fix is
 * offered in the editor only.
 */
export type FixForm = {
  title: string;
  /**
   * The edits, in any files. Edits at offset 0 of a file that does not exist create it (a helper
   * file the fix writes once); the file's own errors then count against the fix.
   */
  edits: readonly TextEdit[];
  safe?: boolean;
  /**
   * The fix changes the type of a declaration (an annotation), so code far from its edits may stop
   * compiling: when it is tried, a new error anywhere in the files it edits counts against it, not
   * only one on the lines it edits. Code in other files is not checked: a rule offers such a fix
   * only for a declaration those files cannot see.
   */
  changesType?: true;
  /**
   * Set by core, never by a rule: the edits of `edits` that remove an import this fix leaves
   * unused (`Checker.reviewFixes`). Already part of `edits`; kept apart so fixes applied together
   * can remove such imports once, for the whole set (`Checker.verifyFixSet`).
   */
  importCleanup?: readonly TextEdit[];
};
/**
 * A fix and, in `alternatives`, other ways to write it, in order of preference. Before a fix is
 * offered (the editor's menu, `check --fix`, `check --format json`) each form is applied to a copy
 * of the code and the first that adds no TypeScript error on the lines it edits is the one offered
 * (`Checker.reviewFixes`); a fix none of whose forms compiles is not offered. A plain `check`
 * tries nothing and lists the first form.
 */
export type Fix = FixForm & { alternatives?: readonly FixForm[] };

/**
 * What applying a fix's edits to a copy of the code showed: it adds no TypeScript error on the lines
 * it edits (`compiles`; `removesImports`: the edits that remove the imports it leaves unused), it
 * does (`breaks`, with TypeScript's message), or it could not be tried (`unchecked`: an edit
 * outside every program, or past the end of its file).
 */
export type FixVerdict =
  | { kind: "compiles"; removesImports?: readonly TextEdit[] }
  | { kind: "breaks"; error: string }
  | { kind: "unchecked"; reason: string };

/**
 * Fixes verified as the set applied together (`Checker.verifyFixSet`): per fix, whether it is kept
 * (it compiles with the others), and the edits that make the set: the kept fixes' own edits and
 * the removal of every import the set leaves unused, each once.
 */
export type FixSetReview = { kept: readonly boolean[]; edits: readonly TextEdit[] };

/** A form of a fix that does not compile, and TypeScript's first line about it. */
export type RejectedFix = { title: string; reason: string };

/** One finding after its fixes were tried (`Checker.reviewFixes`). */
export type FixReview = {
  /**
   * The finding with only the fixes that compile, each as its first form that does (without
   * `alternatives`). When it had fixes and none compiles, its hint ends with the line
   * "no automatic fix: <TypeScript's message>", from the last form tried of the first fix.
   */
  finding: Finding;
  /** Fixes that could not be tried: never offered, listed by `check --format json` as not verified. */
  unchecked: readonly FixForm[];
  /** Every form that was tried and does not compile. */
  rejected: readonly RejectedFix[];
};

export type Finding =
  | {
      kind: "problem";
      ruleId: string;
      severity: Severity;
      /** The headline: one line saying what is wrong. */
      message: string;
      /** The one-line change to make. */
      hint: string;
      location: Location;
      related: readonly RelatedLocation[];
      fixes: readonly Fix[];
      /**
       * Which kind of finding this is, for a rule that reports several kinds and lets the config
       * set a severity per kind (`option.severities`); absent for a rule with one kind.
       */
      findingKind?: string;
      /**
       * What the finding is about when another rule may report the same cause there
       * (`ReportProblem.about`); read by `RuleMeta.yieldsTo`, then dropped from the result.
       */
      about?: Location;
      /**
       * The finding stands against a guarantee the code states (`ReportProblem.against`): a proof
       * counts it whatever its severity, and a config that turns its kind off leaves it as an info.
       */
      against?: true;
      /**
       * The guarantees this finding is against, by the id of each stated declaration
       * (`StatedGuarantee.declaration`): a proof reads a guarantee as not proven while a finding
       * names it, whatever the finding's severity or the settings. Set by a rule that says what it
       * is against (`ReportProblem.against`), else from where the finding lies (`linkFindings`);
       * absent when no guarantee is known for it.
       */
      guarantees?: readonly string[];
      /**
       * What the rule's claim rests on, as data a reader or a tool can check again without the
       * rule (`ReportProblem.evidence`): the state model's certificate, for one rule.
       */
      evidence?: Json;
    }
  /**
   * Analysis could not decide: always reported, never silent. `hint` says what would make it
   * checkable. `shown` is how the config's `unknowns` setting shows it: absent for an info,
   * "warning", or "off" (left out of the list and the editor, still counted in the summary).
   */
  | {
      kind: "unknown";
      ruleId: string;
      message: string;
      hint: string;
      location: Location;
      shown?: "warning" | "off";
      /** The rule asks for its places not checked to be listed (`RuleMeta.listUnknowns`). */
      listed?: true;
      /**
       * The guarantees whose proof stops here (as `guarantees` of a problem): each reads "not
       * checked" at this place, whatever `shown` says.
       */
      guarantees?: readonly string[];
      /** The `facts` lines that would decide it, each a package call no line states. */
      needs?: readonly FactNeed[];
      /** The package calls that decide it and that no `facts` key can name, with why. */
      unnamed?: readonly UnnamedFact[];
    }
  /** A rule threw: the check is incomplete, so it fails CI. */
  | { kind: "failure"; ruleId: string; message: string; hint: string; location: Location };

export type Json =
  null | boolean | number | string | readonly Json[] | { readonly [k: string]: Json };

/**
 * Where a rule sits in its pack: `core` carries the guarantee, `coverage` finds
 * code outside the pack's standard, `convention` checks a team convention rather than a fact
 * about the code (off in every preset; on with the config's `conventions: true` or by its id),
 * `addon` is opt-in by name.
 */
export type RuleTier = (typeof RULE_TIERS)[number];

export type BooleanOption = {
  kind: "boolean";
  default: boolean;
  description: string;
  /**
   * The option turns on a check of a team convention rather than a fact about the code: it is
   * true when the config sets `conventions: true` and does not set the option itself. Only on an
   * option whose `default` is false.
   */
  convention?: true;
  /**
   * Set by stateward from the config, never by it (`asked`: the config names the rule): it is
   * not documented, and a config that sets it gets an error.
   */
  internal?: true;
};
export type NumberOption = {
  kind: "number";
  default: number;
  description: string;
  min?: number;
  max?: number;
  /** When true, only whole numbers are accepted. */
  integer?: boolean;
};
export type StringOption<T extends string = string> = {
  kind: "string";
  default: T;
  description: string;
  /** When present, the only values accepted. */
  oneOf?: readonly T[];
};
export type StringsOption = { kind: "strings"; default: readonly string[]; description: string };
/** Names to lists of strings, such as a file glob and the globs that may write to it. */
export type StringListRecord = Readonly<Record<string, readonly string[]>>;
export type RecordOption = { kind: "record"; default: StringListRecord; description: string };
/** A severity (or "off") per kind of finding, set by the config; a kind it leaves out keeps the rule's severity. */
export type SeverityMap<K extends string = string> = Readonly<Partial<Record<K, RuleSetting>>>;
/**
 * The severity of each kind of finding a rule reports, where the kinds differ in how sure the rule
 * is. `kinds` names each kind and says in plain words what it is; the rule passes the kind to
 * `report`. The default sets none, so every kind has the rule's own severity.
 */
export type SeveritiesOption<K extends string = string> = {
  kind: "severities";
  kinds: Readonly<Record<K, string>>;
  /** Always empty: every kind starts at the rule's own severity. */
  default: SeverityMap;
  description: string;
};

/** One option of a rule, declared once in `RuleMeta.options` (build it with `option.*`). */
export type OptionSpec =
  BooleanOption | NumberOption | StringOption | StringsOption | RecordOption | SeveritiesOption;
export type OptionSpecs = Readonly<Record<string, OptionSpec>>;
/** The specs of a rule that declares no options (what `defineRule` infers when `meta.options` is absent). */
export type NoOptions = Readonly<Record<string, never>>;
/** What an option can hold once parsed. */
export type OptionValue =
  boolean | number | string | readonly string[] | StringListRecord | SeverityMap;
export type Options = Readonly<Record<string, OptionValue>>;

/** The value type of one option spec. */
export type OptionValueOf<O extends OptionSpec> = O extends BooleanOption
  ? boolean
  : O extends NumberOption
    ? number
    : O extends StringsOption
      ? readonly string[]
      : O extends RecordOption
        ? StringListRecord
        : O extends SeveritiesOption<infer K>
          ? SeverityMap<K>
          : O extends StringOption<infer T>
            ? T
            : never;

/** The typed values a rule receives for its declared options. */
export type OptionsOf<S extends OptionSpecs> = { readonly [K in keyof S]: OptionValueOf<S[K]> };

/**
 * What a pack says about a rule before its code is loaded: everything but the `explain` text,
 * which stays in the rule's module. Everything that only reads a rule's settings
 * (config checks, presets, groups, plan, the docs tables) reads this.
 */
export type RuleInfo<S extends OptionSpecs = OptionSpecs, G extends string = string> = {
  description: string;
  /**
   * What the rule finds, as a short phrase for the rules tables of the docs ("a `default` that
   * hides cases of a union"); `description` is the sentence that opens the rule's page.
   */
  summary?: string;
  defaultSeverity: Severity;
  tier: RuleTier;
  /**
   * The group of its pack this rule belongs to (kebab-case, e.g. `switches`). A pack's groups are
   * derived from its rules; a config sets one as `groups: { "<plugin>/<group>": severity }`
   *.
   */
  group: G;
  /** The add-on this rule belongs to (kebab-case); present exactly when `tier` is "addon". */
  addon?: string;
  /**
   * Only for tier `addon`: the rule was on by default until release `since`, and was made an
   * add-on because too few of its findings were right on real projects. Its page says so
   * (`offByDefaultText`), and a config that turns it on in `rules` gets a note with the same
   * figure.
   */
  offByDefault?: OffByDefault;
  /**
   * Add-ons (kebab-case) that widen what this core or coverage rule checks. The rule reads which
   * are on from `FileContext.addons`; they count as add-ons of the plugin, so a config may list them.
   */
  widenedBy?: readonly string[];
  /** A guess, never an error: its severity is capped at "warning" unless the config sets it. */
  heuristic?: true;
  /**
   * Only for tier `convention`: the convention is the project's to state, and the rule reads only
   * what the project states, so it reports nothing until the project states something. It is on
   * like a core rule, without `conventions: true`; the config can still turn it off by its id.
   */
  whenStated?: true;
  /**
   * The rule reads JSDoc in TypeScript files (`@throws`). Files are parsed as tsc parses them,
   * without the JSDoc of TypeScript files, unless a rule that is on asks for it: parsing it costs
   * time on every file.
   */
  needsJsDoc?: true;
  /**
   * Its places not checked are listed by `check` like warnings, not only counted: the developer
   * asked for exactly this check (`@mustHandle` on an error), so a gap in it is news to them.
   */
  listUnknowns?: true;
  /**
   * Rules of the same pack (their keys) whose finding on the same thing says it better: a finding
   * of this rule whose `about` is where one of them reports a problem is left out (one cause, one
   * message). The rules named must be on for it to apply.
   */
  yieldsTo?: readonly string[];
  /**
   * The settings a team may change in the config (`rules: { id: [severity, { name: value }] }`),
   * each declared once here: type, default and description. The rule reads them from `ctx.options`;
   * the generated docs list them.
   */
  options?: S;
  /**
   * Options this rule reads from another rule of its pack, by option name to that rule's key
   * (`{ stableHooks: "dependency-changes-every-render" }`): one setting for both rules. The rule
   * declares the option too; what the config gives there is joined with the other rule's list
   * (`ctx.options` holds both). Only list options (`option.strings`) can be shared.
   */
  sharedOptions?: Readonly<Record<string, string>>;
  /**
   * A library whose types the rule needs to see anything (`React` from `react`): where none of
   * `modules` resolves to declarations from the project, the rule could not run there, and
   * `check`, `plan` and `next` say so instead of calling it clean (never silent). Core only
   * resolves the names; what they are is the pack's knowledge.
   */
  needsTypes?: LibraryTypes;
  /**
   * The rule's fixes prove what they say only with `strictNullChecks` (a `Partial<…>` or a `??`
   * TypeScript then checks): in a project without it, each finding's fix line says so.
   */
  fixNeedsStrictNulls?: true;
  /**
   * The traits this rule proves. The engine lists every reference to each declaration that states
   * one (the reference ledger, `FileContext.ledger`); the rule marks each reference it reads with
   * `FileContext.read`, and a reference it leaves unmarked reads "not checked" in the guarantee's
   * proof.
   */
  proves?: RuleProves;
};

/** Why a rule is off by default: the release that made it so, and its findings checked on real projects. */
export type OffByDefault = {
  /** The release that made it off by default: `"1.3"`. */
  readonly since: string;
  readonly right: number;
  readonly checked: number;
};

/** A library a rule reads by its types: its name as people say it, and the modules that give them. */
export type LibraryTypes = {
  /** As people say it: "React". */
  readonly library: string;
  /** The module names that bring its types, any one is enough: `["react"]`. */
  readonly modules: readonly string[];
};

export type RuleMeta<S extends OptionSpecs = OptionSpecs, G extends string = string> = RuleInfo<
  S,
  G
> & {
  /** Markdown shown by `stateward explain`. */
  explain: string;
};

/** One member of a finite literal union; `label` is how TypeScript prints it, e.g. `Color.Red`. */
export type Literal = { value: string | number | boolean | null | undefined; label: string };

/**
 * One kind of value an expression's type holds (`TypeQueries.valueKindsOf`). `text` is the members
 * of the type the kind stands for, as TypeScript prints them (`string`, `User[] | null[]`,
 * `User | Error`).
 */
export type ValueKind =
  | { kind: "literal"; literal: Literal }
  | { kind: "string"; text: string }
  | { kind: "array"; canBeEmpty: boolean; text: string }
  | { kind: "other"; text: string };

/**
 * A type that is one of TypeScript's own, read from the type's flags (`TypeQueries.builtinTypeOf`).
 * `unresolved` is the type of a name that does not resolve (a missing package or generated file),
 * which TypeScript reads as `any`; `any` is an `any` written or inferred.
 */
export type BuiltinType =
  "any" | "unresolved" | "unknown" | "never" | "void" | "undefined" | "null";

/**
 * A test that narrows a reference by the kind of value it holds rather than by a literal:
 * `typeof x === "string"`, `"p" in x`, `x instanceof C` and a call to a user type guard.
 */
export type NarrowingTest =
  | { kind: "typeof"; typeName: string }
  | { kind: "in"; property: string }
  | { kind: "instanceof"; constructorExpression: ts.Expression }
  | { kind: "guard"; call: ts.CallExpression };

/**
 * The members of a reference's type, by the label TypeScript prints, sorted and each once, and
 * those of them that are gone from its type in the `else` of a test (so a chain of tests covers a
 * member when one of them removes it).
 */
export type NarrowedMembers = { members: readonly string[]; removed: readonly string[] };

/**
 * Where a call's callee takes an abort signal: the index of the parameter, and `"signal"` when the
 * signal is the `signal` property of an options object at that index (`fetch(url, { signal })`).
 */
export type SignalParameter = { readonly index: number; readonly property: "signal" | undefined };

/**
 * `id` is the qualified id "<file relative to the project>#<path>" (`src/cart.ts#useCart.onAdd`;
 * the module itself is "<file>#"): stable across runs and across edits that do not rename or move
 * the declaration.
 */
export type SymbolRef = { readonly id: string; readonly name: string };

/**
 * A declaration whose written type states guarantees (`TypeQueries.statedDeclarationsIn`):
 * `start` is where its node starts, the place a plugin lists it at (`StatedGuarantee.location`).
 */
export type StatedDeclaration = {
  readonly file: string;
  readonly start: number;
  /** The end of the declaration's head: its name and written type, not an initializer or a body. */
  readonly headEnd: number;
  readonly end: number;
  readonly name: string;
  /** The marker type as written: `Pending`. */
  readonly marker: string;
  /** The guarantee names the type states, sorted: `["pending"]`. */
  readonly guarantees: readonly string[];
};

/**
 * How a reference uses a stated declaration, as the reference ledger lists it (closed: a form not
 * listed here is `other`). `call`: the callee of a call or `new`; `read`: read in place (a member
 * read, an operand, a condition); `write`: assigned, changed with `++`, deleted, or a property given
 * its value in an object literal; `alias`: copied to another name (a variable, a field, a default,
 * a destructured name); `import` and `export`: named in an import or export; `argument`: passed to a
 * call or to JSX; `stored`: put in an array or object literal; `returned`: returned or yielded;
 * `jsx-tag` and `jsx-attribute`: a JSX element's tag or attribute name; `type`: named in a type;
 * `computed`: used as a computed key; `other`: anything else (a branch of `?:`, `??`, a `for…of`);
 * `tag`: the JSDoc tag that states the trait (`RuleProves.tags`), standing for the declaration's own
 * body or definition, which its rule reads. The typed flows (`TypeQueries.typedFlowsIn`) are listed by their kind (`FlowKind`).
 */
export type ReferenceForm =
  | "call"
  | "read"
  | "write"
  | "alias"
  | "import"
  | "export"
  | "argument"
  | "stored"
  | "returned"
  | "jsx-tag"
  | "jsx-attribute"
  | "type"
  | "computed"
  | "other"
  | "tag"
  | FlowKind;

/**
 * How a value of a stated type flows (`TypeQueries.typedFlowsIn`): `produced`, a place typed with
 * it gets a value whose own type does not hold it (a cast, an `any`, a plain value, a generic call
 * that returns it); `decided`, the code decides by it (a `switch` subject, a comparison, a key, an
 * `in` test); `escaped`, an object holding a stated member is written in a way no reference names
 * (`Object.assign(this, …)`, a literal for a state whose setter also takes a function).
 */
export type FlowKind = "produced" | "decided" | "escaped";

/**
 * What a typed flow goes through (`StatedReference.via`): `value`, a value given to a typed place;
 * `cast`, `as`, `<T>` or `satisfies`; `any`, an `any` value; `overload`, a return of an overload's
 * implementation; `override`, a value a class member gives where the member it overrides or
 * implements is typed (`override id() { return "x" }` over `id(): OrderId`); `function-type`, a function given where one returning the type is expected;
 * `generic-call`, a call whose type arguments give the type its arguments do not hold;
 * `indirect-call`, `.call`, `.apply`, `.bind`, `Reflect.apply` or `Reflect.construct`; `spread`, a
 * spread argument, attribute or property; `reflect`, `Object.assign`, `Object.defineProperty`,
 * `Reflect.set` or a computed key; `literal`, an object literal; `for-of`, the target of a
 * `for…of`; `derived`, a value made from one by a method (`switch (s.toLowerCase())`);
 * `call`, a value given to a call that decides by it (`list.includes(s)`, `map.get(s)`,
 * `Object.is(s, …)`); `stopped`, the flow scan of the file stopped at its budget here, so the flows after it
 * are not listed.
 */
export type FlowVia =
  | "value"
  | "cast"
  | "any"
  | "overload"
  | "override"
  | "function-type"
  | "generic-call"
  | "indirect-call"
  | "spread"
  | "reflect"
  | "literal"
  | "for-of"
  | "derived"
  | "call"
  | "stopped";

/**
 * What a rule proves (`RuleInfo.proves`): the reference ledger lists every reference to each
 * declaration that states one of these, and the rule marks the ones it reads (`FileContext.read`).
 */
export type RuleProves = {
  /** Traits a value, property or parameter states by its written type (`Owned<T>`). */
  readonly traits?: readonly string[];
  /**
   * Traits a function states by its written return type (`(): Marker<…>`, or a promise of one): the
   * function is the stated declaration, and each call a reference to it.
   */
  readonly returns?: readonly string[];
  /**
   * Traits a module variable with no written type states by the type of the call that makes it
   * (`const ThemeContext = requiredContext<Theme>()`): the variable is the stated declaration.
   */
  readonly made?: readonly string[];
  /**
   * Traits a variable declared by an array destructuring states by a type written on it or on the
   * call that makes it (`const [saving, setSaving] = useState<Pending<boolean>>(false)`): every
   * element whose type holds the trait (as itself, or in a union member, a parameter or a return of
   * a function, up to three levels) refers to one stated declaration, the variable declaration.
   */
  readonly holders?: readonly string[];
  /**
   * Traits whose typed flows enter the ledger, by kind (`TypeQueries.typedFlowsIn`): a type alias
   * stating a trait of `produced` or `decided` is a stated declaration (each name of it in a type
   * a reference), with its flows of that kind; a member stating a trait of `escaped` has its holder's
   * escapes. Listed only when a file of the project declares the trait.
   */
  readonly flows?: {
    readonly produced?: readonly string[];
    readonly decided?: readonly string[];
    readonly escaped?: readonly string[];
  };
  /**
   * JSDoc tags (without `@`) whose declarations enter the ledger under the trait `@<tag>`: a
   * function, a method, a variable holding a function, a property or method of a type, or a type
   * alias the tag is written on. Each reference to it is listed, and the tag itself as a reference
   * of form `tag`, which stands for the declaration's body: the rule reads it there.
   */
  readonly tags?: readonly string[];
};

/** A reference to a stated declaration (`TypeQueries.statedReferencesIn`, `typedFlowsIn`). */
export type StatedReference = {
  /** The id of the declaration (`declarationId`). */
  readonly declaration: string;
  /** The declaration as a symbol: `declarationOf` finds it. */
  readonly symbol: SymbolRef;
  /** The declaration's name, and its marker type as written (`Owned`). */
  readonly name: string;
  readonly marker: string;
  /** The trait the reference is listed for: one entry per trait the declaration states. */
  readonly trait: string;
  /** The identifier, private name or string key that refers to it; for a flow, the expression. */
  readonly node: ts.Node;
  readonly form: ReferenceForm;
  /** For a typed flow (a `FlowKind` form): what it goes through. */
  readonly via?: FlowVia;
  /** The code around it, short and on one line: `w = watchPrices`. */
  readonly text: string;
};

/** A reference in the ledger: a `StatedReference` without its node, as the cache keeps it. */
export type LedgerRef = {
  /** `<file>#<start>` of the reference; `<file>#<start>-<end>` of a typed flow. */
  readonly id: string;
  readonly declaration: string;
  readonly name: string;
  readonly marker: string;
  readonly trait: string;
  readonly form: ReferenceForm;
  readonly via?: FlowVia;
  readonly location: Location;
  readonly text: string;
};

/**
 * What a rule says of a reference it read (`FileContext.read`): `decided`, the rule read it
 * completely (a finding says when it is wrong); `irrelevant`, nothing the guarantee promises
 * depends on it (an import, a read of a part that cannot change it); `handed-on`, the value goes
 * to `to`, which the rule's project side settles (`ProjectContext.read`); `unchecked`, the rule
 * cannot follow it, and `reason` says what it is (after "not checked: ").
 */
export type ReadOutcome =
  | { readonly kind: "decided" }
  | { readonly kind: "irrelevant" }
  | { readonly kind: "handed-on"; readonly to: string }
  | { readonly kind: "unchecked"; readonly reason: string };

/** One rule's mark on a reference of the ledger. */
export type LedgerMark = {
  readonly ruleId: string;
  /** `LedgerRef.id`. */
  readonly ref: string;
  readonly trait: string;
  readonly outcome: ReadOutcome;
};

/**
 * Every reference to each stated declaration of a check, and what the rules said of them: a
 * proof reads a reference its rule did not mark as not checked (`proveGuarantees`).
 */
export type Ledger = {
  /** The traits the ledger lists references for (the active rules' `proves`), sorted. */
  readonly traits: readonly string[];
  /** In file and offset order. */
  readonly refs: readonly LedgerRef[];
  readonly marks: readonly LedgerMark[];
  /**
   * The rule that proves each tag trait (`@neverRejects`, from `RuleProves.tags`): the first active
   * rule, by id, that lists the tag. Absent when no active rule proves a tag.
   */
  readonly tagRules?: Readonly<Record<string, string>>;
};

/** A type alias by its name and the file that declares it. */
export type AliasRef = { readonly name: string; readonly file: string; readonly promised: boolean };

/**
 * The only way rules reach the type checker. This is the backend interface: a TypeScript 7
 * backend replaces its implementation later.
 */
export type TypeQueries = {
  /** Aliases (imports, re-exports) are resolved to the original declaration. */
  symbolAt(node: ts.Node): SymbolRef | undefined;
  /**
   * The symbol of the value a name reads: for the name of a shorthand property (`{ setOn }`), the
   * variable it reads, where `symbolAt` gives the property; otherwise what `symbolAt` gives.
   */
  valueSymbolAt(node: ts.Node): SymbolRef | undefined;
  declarationOf(symbol: SymbolRef): { file: string; node: ts.Node } | undefined;
  /** In the checked set: not node_modules, not .d.ts, not excluded. */
  isOwnFile(file: string): boolean;
  /**
   * The `name` in the nearest package.json above a file that has one (a package.json that is not
   * JSON, or has no name, is passed over), or undefined. A rule tells a library's declarations by
   * it: it holds for a built copy in node_modules, a workspace link and the source alike. Read
   * through the program, so a renamed package changes the dependency fingerprints.
   */
  packageOf(file: string): string | undefined;
  /**
   * What a `facts` key names (0041): `module` resolved as an import of it from the project would
   * (`node:path`, `typeorm`, `@acme/kit/lib/x`), then the dotted `name` through its exports and
   * their members (`Repository.find`), to the declarations of the symbol it reaches. Two keys
   * that resolve to one symbol name the same declarations, however the module's types are
   * written.
   */
  factTarget(module: string, name: string): FactTarget;
  /**
   * The names `factTarget` resolves in `module` up to two levels deep (`join`, `Repository.find`),
   * shortest first: what a "did you mean" chooses from.
   */
  factNames(module: string): readonly string[];
  /**
   * `factTarget` in reverse: the shortest name in `module` that resolves to `declaration`, so a
   * hint's `facts` line names what the call calls. The names tried are the last parts of the
   * declaration's own path in its types (`join`, then `PlatformPath.join`), then `default`, each
   * resolved forward; undefined when none resolves to it.
   */
  factNameOf(module: string, declaration: ts.Node): string | undefined;
  /**
   * The module a `facts` key for `declaration`, a declaration outside the project, is written
   * from, and its name there (`factNameOf`), as `reference` reaches it: the module the project
   * imports it from, as written (a deep path stays deep), followed through the project's own
   * re-exports and aliases to the first module outside the project; else a module the project's
   * files import, the module or package that declares it, or a module of its package the program
   * loads (a global such as `Buffer`, named from a module that exports it). `platform`: the
   * module's types are the platform's. `unnamed` when no such module names it.
   */
  factModuleOf(declaration: ts.Node, reference: ts.Node): FactModule;
  /**
   * The class a module of a package exports under `name` (`QueryFailedError` of `typeorm`), as
   * the project would import it: its declaration, from the package's types. Undefined when the
   * module's types are not in the program or export no class by that name.
   */
  exportedClassOf(module: string, name: string): { file: string; node: ts.Node } | undefined;
  /**
   * The finite literal union of the node's type (a type parameter is widened to its constraint),
   * sorted by label so the order does not depend on what TypeScript checked earlier.
   */
  literalsOf(node: ts.Node): readonly Literal[] | "not-finite";
  /**
   * The property names of the type of an expression, split by whether the property may be absent.
   * `indexSignature` is true when the type also has a string or number index signature.
   * `"not-object"` for a primitive, a union, an array, a tuple or an array-like (a number index and a numeric `length`, such as
   * `RegExpMatchArray`): the rules that ask do not apply.
   * `"generic"` when the keys depend on a type parameter (`Record<K, string>`, `{ [P in K]: n }`):
   * the properties are not known until `K` is, so the type has no key list to judge. Also when a
   * mapped type takes its keys from a type that does not resolve (`keyof typeof NAMES` from a
   * package that is not installed): TypeScript then gives it an index signature for every key.
   */
  propertyKeysOf(
    node: ts.Node,
  ):
    | { required: readonly string[]; optional: readonly string[]; indexSignature: boolean }
    | "not-object"
    | "generic";
  /** Whether the type of an expression includes `undefined`; `any` and `unknown` count as yes. */
  canBeUndefined(node: ts.Node): boolean;
  /** Whether the type of an expression includes `null`; `any` and `unknown` count as yes. */
  canBeNull(node: ts.Node): boolean;
  /** Whether the type of an expression includes `false` (`boolean` does); `any` and `unknown` count as yes. */
  canBeFalse(node: ts.Node): boolean;

  /**
   * Whether `propertyName` discriminates the type of the object expression (a type parameter
   * widened to its constraint): the type is a union, every member is an object type (an
   * intersection too) whose property is a literal or a union of literals (string, number, boolean,
   * enum member), and not every member has the same one. Then narrowing on `object.propertyName`
   * narrows `object` itself, as TypeScript does: `object` is `never` in a `default` that handles
   * every case, and `object.propertyName` no longer compiles there. `null` and `undefined` members
   * are ignored (`s?.kind` with `s: S | undefined` narrows `s`). False for a plain object, when
   * every member has the same union (`"x" | "y"`), or when a property is optional or wider.
   */
  isDiscriminant(object: ts.Node, propertyName: string): boolean;
  /** The type of an expression as TypeScript prints it, on one line (`Record<string, string>`). */
  typeTextOf(node: ts.Node): string;
  /**
   * Whether two expressions have the same type: each is assignable to the other. Two types that
   * print the same name (a local `Phase` and an imported one) can differ; this compares the types.
   * False when either is `any`, written or from a type that does not resolve.
   */
  sameType(a: ts.Node, b: ts.Node): boolean;
  /**
   * Whether the type an object declares for the entry an element access reads, before any
   * narrowing, already admits a missing value: `unknown`, `any`, or a union with `undefined`
   * (`Record<string, unknown>`). TypeScript then makes the code check the value before using it.
   * False when the entry's declared type cannot be found.
   */
  declaredEntryCanBeMissing(access: ts.ElementAccessExpression): boolean;
  /**
   * The type the surrounding code expects for an expression, as `typeTextOf` prints it: for a
   * function written as a JSX attribute, the declared type of that prop (`() => Promise<void>`);
   * for an argument, its parameter's type. Undefined when nothing around it gives one.
   */
  contextualTypeTextOf(node: ts.Expression): string | undefined;
  /**
   * Whether the type the surrounding code expects for an expression (as `contextualTypeTextOf`)
   * is a function that returns a promise: every member but `undefined` and `null` can be called,
   * and every call signature returns only promise-like types (not `void | Promise<void>`). Read from the type, not its text, so a
   * type alias (`onSave: SaveHandler`) or a method (`onSave(): Promise<void>`) counts. False when
   * nothing gives one.
   */
  expectsPromiseReturn(node: ts.Expression): boolean;
  /**
   * Whether the type the surrounding code expects for an expression is a function that may return
   * a function: some call signature's return type has a callable member (`() => void | Destructor`,
   * as an effect callback is typed). What such a function returns may be called later, as a
   * cleanup, by code stateward does not read. False when nothing gives one.
   */
  expectsCallableReturn(node: ts.Expression): boolean;
  /**
   * Whether argument `argumentIndex` of the call goes to a parameter that the called function's
   * declaration types as the `never` keyword. A rest parameter or a missing declaration is false.
   */
  parameterIsNever(call: ts.CallExpression, argumentIndex: number): boolean;
  /**
   * The files that declare the unique-symbol keys (`[key]: …` where `key` is a `unique symbol`)
   * of the properties of a type, sorted, each once. The node is an expression or a type node.
   * Empty for a type with no such key. A library that brands types with a private symbol is
   * recognised by where that symbol is declared.
   */
  uniqueSymbolKeyFiles(node: ts.Node): readonly string[];
  /**
   * The guarantees a type states: one name per optional `"__guarantee:<name>"` property
   * (`Context<T> & { readonly "__guarantee:required-context"?: true }`), sorted. Traits combine by intersection: `Owned<Opaque<string, "Id">>` gives both. The type is
   * the one of an expression or type node, or the declared type of a symbol (a variable's type, a
   * type alias's type), resolved through aliases, generics and re-exports. A type parameter is
   * widened to its constraint; `null` and `undefined` members are left out, and every other member
   * of a union must state a guarantee for it to count. A required marker property
   * states none (that is a brand, not a guarantee). The names mean nothing to core; each plugin
   * reads its own.
   */
  guaranteesOf(target: ts.Node | SymbolRef): readonly string[];
  /**
   * The guarantees of the type the surrounding code expects for an expression (as
   * `contextualTypeTextOf`), read as `guaranteesOf` reads a type: `{ … }` returned from a function
   * typed `OrderId`, or passed to a parameter of that type. Empty when nothing is expected.
   */
  contextualGuaranteesOf(node: ts.Expression): readonly string[];
  /**
   * The values a trait's marker property holds, sorted: `"OrderId"` for
   * `Opaque<string, "OrderId">`, `true` for `Pending<boolean>`, `"saving"` for
   * `Pending<Status, "saving">`. Read from the type of the node, of the symbol's declaration, or,
   * with `contextual`, of the type the surrounding code expects for the expression. Undefined when
   * the type does not state the trait; `"not-finite"` when the property's type is not literals.
   */
  /**
   * The literal values of an optional marker property on the type of a node, sorted: `"startsAt"`
   * and `"endsAt"` for `LocalTimestamp<"startsAt" | "endsAt">` declaring
   * `readonly __localTimestamp?: K`. Undefined when no member of the type has the property as an
   * optional property; `"not-finite"` when its type is not literals.
   */
  markerValuesOf(node: ts.Node, property: string): readonly Literal[] | "not-finite" | undefined;
  guaranteeValuesOf(
    target: ts.Node | SymbolRef,
    name: string,
    contextual?: boolean,
  ): readonly Literal[] | "not-finite" | undefined;
  /**
   * How a value is disposed when its type is a standard `Disposable` or `AsyncDisposable`: it has
   * a `[Symbol.dispose]` (`"sync"`) or `[Symbol.asyncDispose]` (`"async"`) method, declared in
   * `file`. Undefined for any other type, and for `any`.
   */
  disposeOf(node: ts.Node): { readonly kind: "sync" | "async"; readonly file: string } | undefined;
  /**
   * The type alias the surrounding code expects for an expression (`OrderId` for an argument of
   * `save(id: OrderId)`; `OrderId | undefined` gives `OrderId`), as a symbol whose declaration
   * `declarationOf` finds. Undefined when nothing is expected, the type is not one alias, or the
   * alias is generic.
   */
  contextualAliasOf(node: ts.Expression): SymbolRef | undefined;
  /**
   * The type aliases (not generic ones) that the type of an expression, or with `contextual` the
   * type the surrounding code expects for it, holds inside: the elements and type arguments of an
   * array, tuple, `Map`, `Set` or `Promise`, and the properties of an object type, up to three
   * levels down (`OrderId` in `OrderId[]`, `Map<string, OrderId>`, `{ id: OrderId }`). The type
   * itself is not listed (`contextualAliasOf` gives it), and an alias is not entered. Sorted by
   * name; each once.
   */
  heldAliasesOf(node: ts.Expression, contextual?: boolean): readonly SymbolRef[];
  /**
   * The property a name destructured from an object reads: `cacheEntryRemoved` of the
   * parameter's type for `{ cacheEntryRemoved }`, as a symbol whose declaration `declarationOf`
   * finds. Undefined for a rest element, an array pattern, a computed key, or a type with no such
   * property.
   */
  bindingPropertyOf(element: ts.BindingElement): SymbolRef | undefined;
  /**
   * Whether any file of the program (the project's or a package's) writes the marker property of
   * a trait, `"__guarantee:<name>"`: a rule skips work for a trait nobody states.
   */
  declaresTrait(name: string): boolean;
  /**
   * The declarations of `sourceFile` that state a guarantee in their written type: a variable, a
   * property (a `#private` field, a member of an object type), a parameter of a function with a
   * body, or a type alias (not a generic one, which is how a marker is defined), whose annotation
   * names a type that states one or more guarantees. Empty when no file of the program writes a
   * marker. In source order.
   */
  statedDeclarationsIn(sourceFile: ts.SourceFile): readonly StatedDeclaration[];
  /**
   * Every reference in `sourceFile` to a declaration of the project that states a trait of
   * `proves` (the reference ledger): an identifier, private name, string key, JSX name, import or
   * export name, shorthand property, destructured name or contextually typed property name whose
   * symbol, after aliases and to its root, is such a declaration. A value, property or parameter
   * states a trait by its written type (a rest parameter by its elements), a function by its
   * written return type or a promise of it (`proves.returns`), a declaration with a JSDoc tag of
   * `proves.tags` by the tag (and the tag itself, form `tag`). Each with its form. Sorted by
   * offset, then declaration and trait. Empty when no file of the program writes a marker or a tag.
   */
  statedReferencesIn(sourceFile: ts.SourceFile, proves: RuleProves): readonly StatedReference[];
  /**
   * The typed flows in `sourceFile` of the traits `proves.flows` lists (the reference ledger's
   * flows): at a return, an argument (a spread one too), an initializer, an assignment, a property
   * or element of a literal, a JSX attribute or spread, a `yield`, a cast and a `for…of` target, each
   * value given to a place whose type holds a stated type alias its own type does not (`produced`);
   * each value of a stated alias the code decides by (`decided`: a `switch` subject, a comparison, a
   * key, an `in` test); each holder of a stated member written by reflection or in an object literal
   * whose members no reference names (`escaped`). Only in a file whose imports reach a declaring
   * file. Past `budget` type questions (default `FLOW_BUDGET`), the scan stops: one flow of `via`
   * `stopped` for each stated declaration, at the node where it stopped. Sorted by offset, then end,
   * declaration and trait. Empty when no file of the program declares a flow trait.
   */
  typedFlowsIn(
    sourceFile: ts.SourceFile,
    proves: RuleProves,
    budget?: number,
  ): readonly StatedReference[];
  /**
   * Whether every value the node's type can hold is a primitive, or an array or tuple of them (up to
   * three levels): a copy of it shares nothing that can be changed.
   */
  holdsOnlyPrimitives(node: ts.Node): boolean;
  /**
   * The declaration a value is, as far as its type says: the function, class or method whose type
   * `node` has (`w` in `const w = watchPrices` and `watchPrices` in `const { watchPrices } = await
   * import(…)` both give `watchPrices`). Undefined when the type belongs to no declaration (a
   * union, a primitive, an object literal type). It follows no assignment: a wrapper function is
   * its own declaration.
   */
  valueOriginOf(node: ts.Node): SymbolRef | undefined;
  /**
   * Whether a file of the project declares a member named `[Symbol.dispose]` or
   * `[Symbol.asyncDispose]` (a class, an interface, a type or an object literal), read from the
   * syntax once per program: only such a member states the release trait by its type.
   */
  declaresDispose(): boolean;
  /**
   * The other names the project's files give a binding, by the name they rename: `onSnapshot` →
   * `listen` for `import { onSnapshot as listen }`, `export { onSnapshot as listen }`,
   * `const listen = onSnapshot` (or `= db.onSnapshot`) and `const { onSnapshot: listen } = db`.
   * Read from the syntax once per program.
   */
  renamedBindings(): ReadonlyMap<string, ReadonlySet<string>>;
  /**
   * The type alias a value's type is an instance of, found from its declaration: after awaiting a
   * `Promise`, every member of the type must be written in the same alias (`Result<T, E>` and
   * `Promise<Result<T, E>>` both give `Result`, however the alias is renamed or its members are
   * merged by inference). `promised` is whether the node's type is a promise. Undefined for a type
   * with another member (`undefined`, a primitive) or members of different aliases. A library is
   * recognised by where its alias is declared.
   */
  awaitedAliasOf(node: ts.Node): AliasRef | undefined;
  /** As `awaitedAliasOf`, for what a function declaration, function expression, arrow or method returns (declared or inferred). */
  returnAliasOf(fn: ts.SignatureDeclaration): AliasRef | undefined;
  /**
   * The type alias that names the type of an expression as written (`TouchpointStatus` for
   * `touchpointStatus()` declared to return it; a type parameter widened to its constraint), or
   * undefined when the type has no alias or the alias takes type arguments. `declaration` is the
   * alias's declaration.
   */
  typeAliasOf(node: ts.Node):
    | {
        readonly name: string;
        readonly file: string;
        readonly declaration: ts.TypeAliasDeclaration;
      }
    | undefined;
  /**
   * Where `fromFile` would import the type alias `name` declared in `file` from, written as
   * TypeScript's own auto-import writes it: a relative path to a checked file (with `.js`, `.ts`
   * or no extension, as the relative imports of `fromFile` already end, else as the module
   * resolution needs), or the package's name when its entry exports the alias. Undefined when
   * the declaring module does not export it under that name, or when `fromFile` is `file`.
   */
  importSpecifierFor(alias: { name: string; file: string }, fromFile: string): string | undefined;
  /**
   * Whether the type of `from` (an expression), without `null` and `undefined`, is assignable to
   * the type of `to` (a type node), without them: a cast from one to the other only removes
   * `null` or `undefined` and builds nothing new. False when `from` is `any` or `unknown`, which
   * are assignable to everything and so prove nothing.
   */
  isAssignableWithoutNullish(from: ts.Node, to: ts.Node): boolean;
  /**
   * Whether the type of `from` (an expression) is assignable to the type of `to` (an expression or
   * a declaration's name). False when `from` is `any` or `unknown`, which prove nothing.
   */
  isAssignableTo(from: ts.Node, to: ts.Node): boolean;
  /**
   * Whether a value of `output`, and `undefined` too when `orUndefined`, is assignable to the
   * declared type of `target` (a declaration's name). `output` is a type node, read awaited (a
   * `Promise<T>` gives `T`), or one of TypeScript's own types by name; `"array"` is an array of any
   * items. A brand on the target (`string & { __brand: "Uuid" }`) counts as the type it brands:
   * it adds no runtime value. Undefined when the type node is `any` or `unknown`, which states
   * nothing.
   */
  valueAssignableTo(
    output: ts.TypeNode | "string" | "number" | "boolean" | "array",
    orUndefined: boolean,
    target: ts.Node,
  ): boolean | undefined;
  /**
   * Whether argument `argumentIndex` of the call goes to a parameter through which the callee
   * cannot add, change or remove a key: `Readonly<Record<string, V>>`, a type with a `readonly`
   * index signature and no writable property, `ReadonlyMap`, `ReadonlySet` or `ReadonlyArray`
   * (each possibly with `null` or `undefined`). A rest parameter, an argument after a spread, a
   * type parameter without such a constraint, `any` and a missing declaration are false. Properties
   * count as readonly only when declared `readonly`, so `Readonly<{ a: string; [k: string]: string }>`
   * is false.
   */
  parameterIsReadonly(call: ts.CallExpression, argumentIndex: number): boolean;
  /**
   * What `test` does to the type of `reference` (a type parameter widened to its constraint,
   * split into union members): which members the test removes from the type in its `else`, as
   * TypeScript's own narrowing does. `"undecided"` when that cannot be said without guessing:
   * a member that is not an object, a primitive or a literal the form can place, a custom
   * `Symbol.hasInstance`, a type guard on `any`, a name that is not a `typeof` result, two members
   * with one label.
   */
  narrowedBy(reference: ts.Node, test: NarrowingTest): NarrowedMembers | "undecided";
  /**
   * The argument that a call to a user type guard (`isX(value): value is X`, not `asserts`) tells
   * the type of; undefined when the called function is not a type guard on a parameter.
   */
  guardedArgument(call: ts.CallExpression): ts.Expression | undefined;
  /**
   * Whether the type of an expression is TypeScript's error type: it came from something that does
   * not resolve (an import of a missing package, an unknown name). Unlike a written `any`, it
   * says the type is unknown here, so a rule must not read it as `string` or as anything else.
   */
  isErrorType(node: ts.Node): boolean;
  /**
   * Whether the type of an expression is `any`: written so, the value of an untyped `require`, or
   * the error type. No type states what such a value is or what calling it does.
   */
  hasNoType(node: ts.Node): boolean;
  /**
   * Whether the type of an expression, or the type a type node names, is `any` or `unknown`
   * (read from the type's flags, not its text): it states nothing about the value. Unlike
   * `hasNoType`, `unknown` counts, and so does the error type.
   */
  isOpenType(node: ts.Node): boolean;
  /**
   * Which of TypeScript's own types the type of an expression, or the type a type node names, is,
   * read from the type's flags, not its text (`type Nothing = void` is `void`); undefined for any
   * other type, a union included. `"awaited"` reads what awaiting it gives (`Promise<void>` is
   * `void`). A type that does not resolve is `unresolved`, not `any`, and so is a union with one
   * (`TIssue | undefined` when `TIssue` is missing).
   */
  builtinTypeOf(node: ts.Node, read: "as-is" | "awaited"): BuiltinType | undefined;
  /**
   * Whether the type of an expression is promise-like: awaiting it gives another type
   * (`Promise<T>`, a thenable, `Promise<T> | undefined`). `any` and `unknown` are false.
   */
  isPromiseLike(node: ts.Node): boolean;
  /** As `isPromiseLike`, for what a function declaration, function expression, arrow or method returns (declared or inferred). */
  returnsPromiseLike(fn: ts.SignatureDeclaration): boolean;
  /**
   * Whether what a function declaration returns can be a promise: a promise-like type, `any`,
   * `unknown`, a type parameter (`<T>(): T`), a type `Promise` is assignable to (`object`), or a
   * union with such a member. False only for a type that cannot be one (`string`, `void`, a class
   * without `then`).
   */
  mayReturnPromise(fn: ts.SignatureDeclaration): boolean;
  /**
   * Whether the type of an expression has a method `name` whose every call signature returns a
   * promise-like type, as `isPromiseLike` reads it (`release(): Promise<void>`, and
   * `Promise<void> | void`). False when it has no such method.
   */
  methodReturnsPromiseLike(node: ts.Node, name: string): boolean;
  /**
   * Whether the type of an expression surely has property `name` with a value: every member of
   * its type (a type parameter widened to its constraint) declares it, not optional, and its type
   * does not include `undefined`, `void`, `null`, `any` or `unknown`.
   */
  hasDefinedProperty(node: ts.Node, name: string): boolean;
  /**
   * The names of the properties typed `never` in a member of the union an expression is read as:
   * its contextual type (what a setter or a parameter accepts) when it has one, else its own type
   * (a function that takes a union is not a member with properties: it adds none). `{ status:
   * "failed"; error: never }` gives `error`: the type says nothing can fill that field, so the
   * state cannot happen. Sorted, without duplicates; empty when the type is not known.
   */
  neverFieldsOf(node: ts.Expression): readonly string[];
  /**
   * Whether the value of an expression can be called: its type, without `null` and `undefined`
   * (a type parameter widened to its constraint), has a call signature in every member. `any`
   * and `unknown` are false.
   */
  isCallable(node: ts.Node): boolean;
  /**
   * The properties that tell the members of the type of `node` apart (a type parameter widened to
   * its constraint; `null` and `undefined` members ignored), sorted: the type is a union of two
   * or more object types, every member has the property with one unit literal type, and the
   * literals are not all the same. Empty for any other type.
   */
  discriminantsOf(node: ts.Node): readonly string[];
  /**
   * The literal values `property` takes over the members of the type of `node` (a type parameter
   * widened to its constraint; `null` and `undefined` members ignored), sorted by label, each
   * once. A reference's narrowed type counts: after `if (state.status !== "paying") return state`,
   * `state` gives only "paying". `"not-finite"` when a member lacks the property or its type is
   * not a union of unit literals (a `string`), or for a type with no object member. Empty for
   * `never` (a value that cannot exist has no tag).
   */
  tagsOf(node: ts.Node, property: string): readonly Literal[] | "not-finite";
  /**
   * As `tagsOf`, for the type an expression gives once awaited (the type itself when it is not a
   * promise), with how many members that type has (`null` and `undefined` left out): a union of
   * two objects told apart by `ok: true` and `ok: false` has 2, an object with `ok: boolean` has 1.
   * `"missing"` when a member is not an object type or does not have the property at all (a
   * method has it: its type is not a unit literal, so its tags are `"not-finite"`). `any`,
   * `unknown` and a type with only `null` and `undefined` are `"missing"`.
   */
  awaitedTagsOf(
    node: ts.Node,
    property: string,
  ): { readonly members: number; readonly tags: readonly Literal[] | "not-finite" } | "missing";
  /**
   * Whether the property access `a.b.c` can never be assigned through: each property on the path
   * is `readonly` in every member of its object's type, declared so or by a `readonly` mapped
   * type (`Readonly<T>`). False for anything that is not a property access chain.
   */
  isReadonlyPath(node: ts.Expression): boolean;
  /**
   * Whether the prop a JSX attribute gives its value to is declared in the project with a type no
   * code can change through: every property `readonly` (declared so, or by `Readonly<T>`), with a
   * primitive or such a type in turn; a `ReadonlyArray` of such values; no method, no function, no
   * mutable array, `Map` or `Set`. False for a prop declared in a package, or with no declaration.
   */
  propIsDeeplyReadonly(attribute: ts.JsxAttribute): boolean;
  /**
   * Whether the call may change what it is given: `argument` is the index of an argument, or
   * `"receiver"` for the object a method is called on. True only when the callee's declaration is
   * in a checked file and, for an argument, its declared parameter type (not the instantiated
   * one) is an object type with a writable property, a method or a writable index signature.
   * False when the callee cannot be found or is declared in a library (stateward cannot see what
   * it does), when the parameter is `readonly` all through, a rest parameter, a primitive,
   * `unknown` or `any`, or the argument follows a spread.
   */
  callMayChange(call: ts.CallExpression | ts.NewExpression, argument: number | "receiver"): boolean;
  /**
   * Whether a file is an entry of the package it belongs to: named by the nearest package.json's
   * `main`, `module`, `types` or `exports` (a build folder `dist`, `build`, `lib` or `out` is
   * read as `src`; a `*` pattern is not followed). Code outside the checked files can import
   * what such a file exports.
   */
  isPackageEntry(file: string): boolean;
  /**
   * The packages the nearest package.json above a file (any, named or not) lists in
   * `dependencies`, `devDependencies`, `peerDependencies` or `optionalDependencies`, sorted, each
   * once; empty when there is none or it is not JSON. A rule tells by it which tools the project
   * uses (a compiler plugin that changes what the code means). Read through the program, so a
   * changed manifest changes the fingerprints of the files under it.
   */
  dependenciesOf(file: string): readonly string[];
  /**
   * Whether every value of an expression's type is compared by value: string, number, bigint,
   * boolean, an enum, a literal of these, `null`, `undefined` or `void`, or a union of them (a
   * type parameter widened to its constraint). Two equal such values are `===`, so a new one each
   * time is still the same value. False for objects, functions, symbols, `any` and `unknown`.
   */
  isPrimitive(node: ts.Node): boolean;
  /**
   * Whether every value of an expression's type is a number: `number`, a number literal or a
   * numeric enum (a type parameter widened to its constraint; a branded `number & {…}` counts).
   * False for `bigint`, `any` and `unknown`: dividing a `bigint` by zero throws.
   */
  isNumber(node: ts.Node): boolean;
  /**
   * The platform's own type of an expression's value, by its name in TypeScript's lib or Node's
   * types (`Array`, `Map`, `String` for a string or a branded string, `Math`, `MapConstructor` for
   * `Map` itself), when
   * every member of its type (`null` and `undefined` aside) is that one type and no class or
   * interface of the project extends or implements it (a value typed `Map` may then be the
   * project's subclass). A tuple is `Array`. Undefined for anything else: a type of the project or
   * a package, a union of two types, `any`, `unknown`.
   */
  platformTypeOf(node: ts.Node): string | undefined;
  /**
   * For an expression whose type is the platform's array or a tuple (every member of a union), and
   * so iterates without running code of the project: `"primitives"` when every element type is one
   * `isPrimitive` accepts, `"values"` otherwise. Undefined when the type is anything else
   * (`Iterable<T>`, a `Set`, a union with one).
   */
  arrayElementsOf(node: ts.Node): "primitives" | "values" | undefined;
  /**
   * For an expression whose type is the platform's array or a tuple (every member of a union):
   * whether a value of it can have no element. True for `T[]`, `readonly T[]` and a tuple whose
   * elements are all optional or rest (`[T?]`, `[...T[]]`); false when every member is a tuple
   * with a required element (`[T, ...T[]]`). Undefined when the type is anything else.
   */
  arrayCanBeEmpty(node: ts.Node): boolean | undefined;
  /**
   * The members of an expression's type, as the kinds of value it can hold (a type parameter
   * widened to its constraint), for a pack that splits a state's values into classes: each literal
   * (`true`, `"idle"`, `null`, `undefined`), a string, an array or tuple (with whether it can be
   * empty), or any other value. Sorted, so the order does not depend on what TypeScript checked
   * first. `"unknown"` for `any`, `unknown` and a type the checker could not resolve.
   */
  valueKindsOf(node: ts.Node): readonly ValueKind[] | "unknown";
  /**
   * Whether a property read, an element read or a destructured property runs no code and cannot
   * throw, as far as the declared types say: the member is declared a property (never an accessor)
   * of a class, an interface, an object type, a mapped type such as `Record`, an enum or a module
   * (a class that gives an interface's property as a getter is not seen); or a property of the
   * platform's types on its closed list (`length` of an array or string, `size` of a `Map`).
   * An element read is plain with a literal index inside a tuple, a literal key of such a member, or
   * a key of an index signature whose value is a primitive and is not read further (`xs[0].length`
   * throws on an empty array). An array pattern is plain on an array.
   */
  readIsPlain(
    node: ts.PropertyAccessExpression | ts.ElementAccessExpression | ts.BindingElement,
  ): boolean;
  /**
   * Whether reading or writing a property may run a getter or setter of the project: the member is
   * declared as one, with a body. A member declared as a property is read as one, as far as the
   * declared types say (a class that gives an interface's property as a getter is not seen).
   */
  readMayRunAccessor(node: ts.PropertyAccessExpression): boolean;
  /**
   * Whether a name is declared by the platform only: TypeScript's lib, Node's types or a package
   * the config's `platform` names, not the project or another package (`String`, `setTimeout`).
   */
  isPlatformName(node: ts.Node): boolean;
  /**
   * The packages outside the platform that declare a global name (`setInterval` in a
   * `declare global` of a package's types), sorted; empty for a name the platform alone declares,
   * an imported name, or one no package declares. A name some package declares is not the
   * platform's (`isPlatformName`) until the config's `platform` lists that package.
   */
  globalPackagesOf(node: ts.Node): readonly string[];
  /**
   * Whether the type of the right side of `instanceof` is a class the test cannot run code of: a
   * constructor of the platform, or a class of the project with no static `Symbol.hasInstance`.
   */
  isPlainClass(node: ts.Expression): boolean;
  /**
   * Whether the type of an expression is declared outside the project: in a package (a file found
   * through node_modules) or in TypeScript's own lib. What is asked is where the type is named: its
   * alias (`type Mode = ...`), its enum, or, for a property read (`event.type`), the property; a
   * type parameter is widened to its constraint. False when that place is a project file, and when
   * the type has no such place (a union written inline on a local, `"a" | "b"`).
   */
  isLibraryType(node: ts.Node): boolean;
  /**
   * The index signature of the type of an expression (a type parameter widened to its
   * constraint): its key kind (`string` wins over `number`), its value type as TypeScript prints
   * it, and whether that value type includes `undefined` (`Partial<Record<string, V>>`,
   * `{ [key: string]: V | undefined }`: a lookup may find nothing, and the type says so).
   * Undefined for a type without one.
   */
  indexSignatureOf(
    node: ts.Node,
  ): { keyKind: "string" | "number"; valueText: string; valueCanBeUndefined: boolean } | undefined;
  /**
   * Whether the value of an expression is a promise that reports failure in its value instead of
   * rejecting: its type has an `unwrap` method (the call that rejects instead), and what it
   * resolves to is a union with a member that has an `error` property (`{ data } | { error }`).
   * Awaiting it never throws for that failure. `any` and `unknown` are false.
   */
  settlesWithError(node: ts.Node): boolean;
  /**
   * The JSDoc tag names (without `@`) written on what a call calls: the function itself, the
   * property or variable it is reached through (a prop destructured from a parameter included),
   * and the type alias of its type. A project's way to say what no type can (`@neverRejects`).
   * The project's JSDoc is parsed only when a rule that is on sets `needsJsDoc`.
   */
  calleeTags(call: ts.CallExpression): readonly string[];
  /**
   * Where the function a call resolves to takes an abort signal: the first parameter whose type
   * (without `null` and `undefined`, a type parameter widened to its constraint) is a signal, or
   * an object type with a writable `signal` property that is one (an options object; a `Request`,
   * whose `signal` is readonly, is not). A signal is an object type with an
   * `aborted` property of type `boolean`: the platform's `AbortSignal`, and a library's own
   * (`GenericAbortSignal`). Read from the signature TypeScript picks for the call as written, so
   * an optional parameter the call leaves out counts (`fetch(url)`). Undefined when no parameter
   * takes one, the call does not resolve, or the parameter is a rest parameter.
   */
  signalParameterOf(call: ts.CallExpression | ts.NewExpression): SignalParameter | undefined;
  /**
   * Whether TypeScript reports that the end of a function can be reached although the function
   * must return a value: TS2366 (the return type does not include `undefined`), TS2355 (a
   * declared type that is not `void`, `any` or `undefined`), TS2534 (a function returning
   * `never`) or TS7030 (`noImplicitReturns`: not all code paths return a value). Only the errors
   * TypeScript reports on the function itself (its name, signature or return type) count, not
   * those in its body. Asks for the type errors of the function's file, once per file.
   */
  reportsReachableEnd(fn: ts.FunctionLikeDeclaration): boolean;
  /**
   * The constructor TypeScript writes into the decorator metadata of a parameter
   * (`design:paramtypes`) or a property (`design:type`), following the compiler's rules: unions
   * and intersections are `Object` unless every member gives the same, literal types give their
   * primitive, enums give the kind of their members, type aliases are resolved. `not-emitted` when
   * the file's tsconfig does not emit decorator metadata.
   */
  metadataTypeOf(node: ts.ParameterDeclaration | ts.PropertyDeclaration): DecoratorMetadata;
  /**
   * The classes whose instances the value of an expression can hold, after awaiting a promise:
   * each member of a union or an intersection, the elements of an array or a tuple, and, up to
   * `depth` levels, the properties of an object type that is not a class instance (a wrapper such
   * as `{ data: User[] }`). A class's own properties are not entered. `path` says where the
   * instance sits (`""` for the value itself, `"data[]"` for the elements of its `data`). `any` is
   * true when one of the types met is `any` or `unknown`: what it holds is not known.
   */
  instanceClassesOf(node: ts.Node, depth: number): InstanceClasses;
  /**
   * The nearest generic class or interface of a package that the type of an expression is, or
   * extends, with the type arguments it is given there: for `pkg` `typeorm` and the names
   * `Repository` and `MongoRepository`, a value typed `UserRepository` (which extends
   * `Repository<User>`) gives `Repository` and `User`. Read from the type and its base types,
   * nearest first, after removing `null` and `undefined`, up to 8 levels; `this` and a type
   * parameter are read as their constraint, and an intersection (`Repository<User> & { … }`, what
   * TypeORM's `extend` returns) as its members. Undefined when the type
   * is not one of them, or is a union of several types.
   */
  genericBaseOf(node: ts.Node, pkg: string, names: ReadonlySet<string>): GenericBase | undefined;
  /**
   * Whether the type of an expression is, or extends, one of `classes` (class and interface
   * declarations): read from the type and its base types after removing `null` and `undefined`,
   * up to 8 levels. A class itself (`Store.create()`) is read as its instances. False for a union
   * of several types, and for a type it cannot read.
   */
  isOrExtends(node: ts.Node, classes: ReadonlySet<ts.Node>): boolean;
  /**
   * The properties of the type of an expression or a type node (`Env` in `ConfigService<Env>`;
   * a type parameter widened to its constraint), each with its type as TypeScript prints it,
   * sorted by name. Undefined when the type is not an object type.
   */
  propertyTypesOf(node: ts.Node): readonly PropertyTypeText[] | undefined;
  /**
   * Whether argument `argumentIndex` of the call goes to a parameter declared `unknown`, or typed
   * by a type parameter of the function itself with no constraint or the constraint `unknown`
   * (`<T>(value: T)`, not the `V` of `Map<K, V>.set`): the
   * callee accepts any value and so must check it. Read from the declaration of the signature
   * TypeScript picks for the call, before its type parameters are filled in. False for a rest
   * parameter, an argument after a spread, and a call that does not resolve.
   */
  parameterTakesUnknown(call: ts.CallExpression, argumentIndex: number): boolean;
  /**
   * The type of an expression (`"type"`), the type the surrounding code expects for it
   * (`"contextual"`, as `contextualTypeTextOf`), or the type a type node names, as a check written
   * in code can test it (`TypeShape`). Undefined when such a check cannot be written from the type
   * alone: a generic type (other than an array), a function, a tuple, an index signature, an
   * intersection, an enum, a class with a private member, a type of the platform's lib other than
   * an array (`Date`, `Map`), `any`, `unknown`, `symbol`, or nesting deeper than 8 levels.
   */
  typeShapeOf(node: ts.Node, from: "type" | "contextual"): TypeShape | undefined;
};

/**
 * A type as a check written in code tests it (`TypeQueries.typeShapeOf`). `boolean` is a primitive,
 * not the union of `true` and `false`. An object's `text` is how the code can name its type: its
 * alias, interface or class name, or the object type written out. A `recursive` shape is a named
 * object type met again inside itself.
 */
export type TypeShape =
  | { readonly kind: "primitive"; readonly name: "string" | "number" | "boolean" | "bigint" }
  | { readonly kind: "literal"; readonly literal: Literal }
  | { readonly kind: "union"; readonly members: readonly TypeShape[] }
  | { readonly kind: "array"; readonly element: TypeShape }
  | {
      readonly kind: "object";
      /** The type's identity: where it is declared, so two types of one name differ. */
      readonly id: string;
      readonly name: string | undefined;
      readonly text: string;
      readonly properties: readonly TypeShapeProperty[];
    }
  | { readonly kind: "recursive"; readonly id: string; readonly name: string };

/** One property of an object `TypeShape`, in declaration order. */
export type TypeShapeProperty = {
  readonly name: string;
  readonly optional: boolean;
  readonly shape: TypeShape;
};

/** What `TypeQueries.genericBaseOf` finds: the base's name, and each type argument it is given. */
export type GenericBase = {
  readonly name: string;
  readonly typeArguments: readonly TypeArgument[];
};

/**
 * A type argument: a class of the project or a package, with its declaration, or another type
 * (an interface, a type parameter, `any`), as TypeScript prints it.
 */
export type TypeArgument =
  | { readonly kind: "class"; readonly name: string; readonly declaration: ts.ClassDeclaration }
  | { readonly kind: "other"; readonly text: string };

/** What `TypeQueries.instanceClassesOf` finds. */
export type InstanceClasses = {
  readonly classes: readonly {
    readonly name: string;
    readonly declaration: ts.ClassDeclaration;
    readonly path: string;
    /** The class is the value's whole type there, not a member of an intersection with it. */
    readonly whole: boolean;
  }[];
  readonly any: boolean;
};

/** One property of a type, as `TypeQueries.propertyTypesOf` gives it. */
export type PropertyTypeText = {
  readonly name: string;
  readonly text: string;
  readonly optional: boolean;
  /** The property's type is `any` or `unknown`. */
  readonly open: boolean;
  /**
   * The platform's own type of the property, `null` and `undefined` aside, as `platformTypeOf`
   * names it (`AbortSignal`); null for any other type.
   */
  readonly platform: string | null;
  /** The property's type includes `null` or `undefined` (an optional property's does). */
  readonly nullish: boolean;
};

/**
 * A constructor TypeScript writes for a declaration into the `design:type` and
 * `design:paramtypes` metadata under `emitDecoratorMetadata` (the compiler's `serializeTypeNode`).
 */
export type MetadataType =
  | {
      readonly kind: "global";
      readonly name:
        | "String"
        | "Number"
        | "Boolean"
        | "Object"
        | "Array"
        | "Promise"
        | "Function"
        | "Symbol"
        | "BigInt";
    }
  /** `void 0`: `undefined`, `void`, `never`, `null`. */
  | { readonly kind: "undefined" }
  /** A class (or another value with construct signatures), by the name the code writes. */
  | { readonly kind: "class"; readonly name: string; readonly symbol: SymbolRef | undefined }
  /** A name that resolves to no type: emitted as `typeof X === "function" ? X : Object`. */
  | { readonly kind: "unresolved"; readonly name: string };

/** What the decorator metadata of a parameter or property holds (`TypeQueries.metadataTypeOf`). */
export type DecoratorMetadata =
  /** The project's tsconfig does not turn on `experimentalDecorators` and `emitDecoratorMetadata`. */
  | { readonly kind: "not-emitted" }
  | {
      readonly kind: "emitted";
      /** What TypeScript writes. */
      readonly type: MetadataType;
      /**
       * The same rules with `null` and `undefined` left out of unions (as TypeScript does without
       * `strictNullChecks`): the runtime type the declaration names, `Number` for `number | undefined`.
       */
      readonly withoutNullish: MetadataType;
    };

export type ReportProblem = {
  message: string;
  hint: string;
  node: ts.Node;
  /** The kind of finding, one of the rule's `option.severities` kinds; its severity comes from there. */
  findingKind?: string;
  /**
   * A lower severity for a finding the rule itself judges a weaker signal: `"info"` (a `default`
   * that hides many cases often means "everything else"), or `"warning"` for a guess. It
   * only ever lowers the rule's severity, never raises it. A severity the config gives this
   * finding's kind (`option.severities`) still wins over it.
   */
  severity?: "info" | "warning";
  /**
   * The finding is against a guarantee the code states (`Pending<T>`, `Owned<T>`): proven strictly,
   * so it is an error while the rule is on, even for a heuristic rule whose shape-based findings
   * are warnings. A severity the config gives this finding's kind still wins over it.
   */
  stated?: true;
  /**
   * The finding stands against a guarantee the code states: a proof counts it whatever its
   * severity (a rule set to `info`, a kind lowered or ignored by an override cannot make the
   * guarantee read proven), and a config that turns its kind `off` still reports it, as an info.
   * It changes no severity otherwise. `stated` implies it.
   *
   * Say which guarantee with the declaration that states it, a node or a symbol (`symbolAt`): the
   * finding is then linked to that guarantee (`Finding.guarantees`), however the code reaches the
   * value (an alias, a destructured import, a Provider in another file). With `true` the engine
   * links the finding from where it lies and its related notes, as far as they say.
   */
  against?: true | ts.Node | SymbolRef;
  related?: readonly { node: ts.Node; message: string }[];
  fixes?: readonly Fix[];
  /**
   * What the finding is about, when another rule of the pack may report that same thing (the
   * table a lookup reads): with `RuleMeta.yieldsTo`, one cause gives one message.
   */
  about?: ts.Node;
  /** What the claim rests on, as JSON that can be checked again without the rule (`Finding.evidence`). */
  evidence?: Json;
};

/**
 * What the config says about a package's functions, by
 * package name, then by function: its name (`get`) or its path in the package's types
 * (`AxiosInstance.get`). `throws` names the classes a call throws, `rejects` those its promise
 * rejects with; a class is named as the package exports it (`AxiosError`) or as a built-in
 * (`TypeError`). An empty list says "nothing".
 */
export type FunctionFacts = {
  readonly throws?: readonly string[];
  readonly rejects?: readonly string[];
  /** What the call returns must be released (the release trait): how it is released. */
  readonly returns?: ReleaseFact;
  /**
   * The promise never rejects: the function's result, or the property itself for a promise
   * property (RTK Query's `cacheEntryRemoved`). An `await` of it is not a way out.
   */
  readonly neverRejects?: true;
  /**
   * The function given as argument `argument` is run by the library, and the function it returns
   * is called later as its cleanup (React's `useEffect`): a value released in that cleanup is
   * released, and what the callback starts is the library's rule's to check.
   */
  readonly cleanup?: { readonly argument: number };
  /**
   * For a NestJS exception filter class of the package: the error classes it catches, as
   * `errors/throws` names classes (`package:axios#AxiosError`, or a bare name of the package or a
   * platform error such as `Error`); `["*"]` catches every error.
   */
  readonly catches?: readonly string[];
  /** For a NestJS guard class of the package: whether it authenticates the request. */
  readonly authenticates?: boolean;
  /**
   * For an error class of the package: the class it extends, as the package exports it
   * (`TypeORMError`) or a platform error (`Error`), so a reader can follow its parents
   * (`nestjs/error-becomes-500` looks for an `HttpException` or a `statusCode` field).
   */
  readonly extends?: string;
  /**
   * For a class of the package: `false` when a method it inherits does not do what the facts of
   * the class that declares it say (TypeORM's `MongoRepository` inherits `save` from `Repository`
   * but runs no SQL). A call on it, or on a class that extends it, then reads only its own lines
   * (`MongoRepository.save`).
   */
  readonly inheritedFacts?: false;
};

/**
 * How a value with the release trait is released, as a `facts` line says it: `"release"`, call the
 * returned function (`onSnapshot`'s unsubscribe); `{ release: "unsubscribe" }`, call that method
 * on the returned value (RxJS's `Subscription`).
 */
export type ReleaseFact = "release" | { readonly release: string };
export type PackageFactsConfig = Readonly<Record<string, Readonly<Record<string, FunctionFacts>>>>;

/**
 * The config's `facts` as written: each package's lines, and optionally under `"@versions"` the
 * semver range of the package's versions they were stated for (`"^3.2.0"`). For a project that
 * runs another version, or one whose version is not known, the package's lines are not applied.
 */
export type PackageFactsInput = Readonly<Record<string, PackageFactsTable>>;

/** One package's lines in the config's `facts`, with the optional `"@versions"` range. */
export type PackageFactsTable = {
  readonly "@versions"?: string;
  readonly [name: string]: FunctionFacts | string | undefined;
};

/**
 * The versions of a package a pack's shipped facts were verified on (`Plugin.factsVerified`): a
 * semver range (`">=0.3.17 <=1.1.2"`), and the evidence. For a project that runs another version,
 * or one whose version is not known, the pack's lines for the package are not applied.
 */
export type VerifiedFacts = { readonly verified: string; readonly evidence: string };

/**
 * A package's facts lines that are not applied in a file: the project runs a version outside the
 * range they are for, or its version is not known. A call they would name is "not checked", with
 * `reason` after "not checked: … : " and `hint`.
 */
export type WithheldFacts = {
  readonly package: string;
  readonly source: "config" | "shipped";
  readonly functions: Readonly<Record<string, FunctionFacts>>;
  readonly reason: string;
  readonly hint: string;
};

/** What a "not checked" finding needs a `facts` line to state of a package call. */
export type FactSide = "throws" | "rejects";

/**
 * A `facts` line that would decide a "not checked" finding (`Finding.needs`): the key that names
 * the call, at the function grain (`"typeorm"`, `"Repository.save"`), the package's version the
 * project runs, and what the line states. The editor and `check --fix` offer to write it, and
 * `stateward coverage --facts` ranks the calls by how many findings each would decide.
 */
export type FactNeed = {
  readonly module: string;
  readonly name: string;
  /** The package's version the project runs; absent when it is not known. */
  readonly version?: string;
  readonly states: readonly FactSide[];
};

/**
 * A `facts` key for a declaration outside the project (`TypeQueries.factModuleOf`): its module
 * and name, `platform` when the module's types are the platform's; `unnamed` when no module
 * names it, with `through`, the module the reference is imported from, when it is imported.
 */
export type FactModule =
  | {
      readonly kind: "named";
      readonly module: string;
      readonly name: string;
      readonly platform: boolean;
    }
  | { readonly kind: "unnamed"; readonly through?: string };

/**
 * The `facts` key for a call or a class outside the project (`factKeyOf`): its module, its name
 * there, and the version of the package that owns the module (absent for the platform's modules
 * and when it is not known); `unnamed` with the code as written and why no key can name it.
 */
export type FactKey =
  | {
      readonly kind: "named";
      readonly module: string;
      readonly name: string;
      readonly version?: string;
    }
  | { readonly kind: "unnamed"; readonly name: string; readonly reason: string };

/** A call a finding depends on that no `facts` key can name (`Finding.unnamed`), and why. */
export type UnnamedFact = { readonly name: string; readonly reason: string };

/**
 * Where a library fact comes from: the config's `facts`, the facts a pack ships (`Plugin.facts`),
 * or not known. A package's code and doc comments are never read for it (0041).
 */
export type FactSource = "config" | "shipped" | "unknown";

/**
 * What a `facts` key names in a program (`TypeQueries.factTarget`): the declarations of the
 * symbol it resolves to; `no-module` when its module does not resolve from the project;
 * `no-name` when the module has no such name; `deferred` when the key goes below a type
 * TypeScript has not resolved (`at` is the name of that type), whose members cannot be listed.
 *
 * `declarations` holds what the key states on any call. A class or package key also names the
 * methods a class inherits: those are in `throughReceiver`, each with the class declarations its
 * receiver must be, or extend (`TypeQueries.isOrExtends`), for the key to state the call. A
 * `"Store.*"` line states `store.find()` on a `Store`, never `base.find()` on its plain `Base`.
 */
export type FactTarget =
  | {
      readonly kind: "found";
      readonly declarations: ReadonlySet<ts.Node>;
      readonly throughReceiver: ReadonlyMap<ts.Node, ReadonlySet<ts.Node>>;
    }
  | { readonly kind: "no-module" }
  | { readonly kind: "no-name" }
  | { readonly kind: "deferred"; readonly at: string };

/**
 * How a plugin knows the functions of one package the project calls, for `stateward deps`: each
 * function by its name, where its facts come from, and why what is unknown is unknown.
 */
export type LibraryUse = {
  readonly package: string;
  readonly version: string;
  readonly functions: readonly {
    readonly name: string;
    readonly source: FactSource;
    /** Why the function is not fully known; empty when it is. */
    readonly unknown: readonly string[];
  }[];
};

/**
 * The noun for the places a guarantee covers, both forms written out ("switch", "switches"): a
 * plural is never made by adding "s".
 */
export type CoveredNoun = { readonly one: string; readonly many: string };

/** A place a stated guarantee covers: a reader of a required context, a writer of owned state. */
export type CoveredPlace = {
  /** How the place is named in a list: `<Profile>`, `useTheme()`. */
  readonly name: string;
  readonly location: Location;
};

/**
 * A guarantee stated in the project's code, as the plugin that proves it reads it
 * (`EditorContributions.guarantees`): for `stateward guarantees` and the editor's hover and code
 * lens. Whether it is proven is not said here: core counts the findings of `ruleId` that name the
 * declaration (a related note at `location`) or lie in a place it covers, so the list and the
 * check never disagree.
 */
/**
 * Where a trait is stated: a standard type that already says it (`Disposable`), the project's
 * marker type (`Owned<T>`), the config's `facts` line for a package, the facts a plugin ships
 * for it (stateward's facts), or a JSDoc tag (`@neverRejects`, `RuleProves.tags`).
 */
export type TraitSource =
  | { readonly kind: "type"; readonly name: string }
  | { readonly kind: "marker" }
  | { readonly kind: "config"; readonly package: string }
  | { readonly kind: "shipped"; readonly package: string }
  | { readonly kind: "tag"; readonly tag: string };

export type StatedGuarantee = {
  /** The guarantee's name, as its marker property writes it: `required-context`. */
  readonly guarantee: string;
  /** Where the trait is stated; a marker when not given. */
  readonly source?: TraitSource;
  /** The marker type as the declaration's type names it: `RequiredContext`. */
  readonly marker: string;
  /** The declaration that states it: `ThemeContext`. */
  readonly name: string;
  /**
   * The id of the declaration (`declarationId(location)`): what `Finding.guarantees` names. A
   * finding is against this guarantee when it lists the id.
   */
  readonly declaration: string;
  /**
   * The declaration. Every error of `ruleId` about this guarantee has a related note here (the
   * note that says where the guarantee is stated): that is how its errors are counted.
   */
  readonly location: Location;
  /** The rule that proves it. */
  readonly ruleId: string;
  /** What it promises, after "Guaranteed: ": "every reader is rendered under its Provider". */
  readonly promise: string;
  /** What `covered` holds, as a noun in both forms: `{ one: "switch", many: "switches" }`. */
  readonly covers: CoveredNoun;
  /** The places the proof covers, in file and offset order; empty when nothing uses it. */
  readonly covered: readonly CoveredPlace[];
  /**
   * Places that use the guarantee's value in a way the rule cannot follow (a change only in a
   * closure nothing calls, an `if` chain over an open value): none is proven, so the guarantee
   * reads "not checked" while one is left, never proven and never unused.
   */
  readonly unchecked?: readonly UncheckedPlace[];
};

/** A place a rule cannot follow, and what is in it, as `not checked: …` says it. */
export type UncheckedPlace = {
  readonly location: Location;
  /** After "not checked: ": "changed only in `later`, which nothing calls". */
  readonly reason: string;
};

export type FileContext<O extends Options = Options> = {
  readonly file: string;
  /** The config's facts about packages (`facts`); `{}` when it gives none. */
  readonly facts: PackageFactsConfig;
  /**
   * The facts the loaded plugins ship for common packages (`Plugin.facts`), joined in plugin
   * order. The config's own `facts` line for a function wins over a shipped one.
   */
  readonly shippedFacts: PackageFactsConfig;
  /**
   * The facts lines of `facts` and `shippedFacts` left out for this file because they are for
   * other versions of their package than the one its project runs (`"@versions"`,
   * `Plugin.factsVerified`); empty for most files. A call one would name is "not checked".
   */
  readonly withheldFacts: readonly WithheldFacts[];
  /** The rule's options: the config's values with the defaults filled in; `{}` when it declares none. */
  readonly options: O;
  readonly sourceFile: ts.SourceFile;
  readonly types: TypeQueries;
  /** The add-ons of this rule's plugin that the config switches on, without the plugin prefix. */
  readonly addons: readonly string[];
  report(problem: ReportProblem): void;
  /** `against`: the declaration whose proof stops here (as `ReportProblem.against`). */
  unknown(input: {
    message: string;
    hint: string;
    node: ts.Node;
    against?: ts.Node | SymbolRef;
    /** The `facts` lines that would decide it (`Finding.needs`). */
    needs?: readonly FactNeed[];
    /** The calls no `facts` key can name (`Finding.unnamed`). */
    unnamed?: readonly UnnamedFact[];
  }): void;
  /**
   * The references in this file to the declarations that state a trait the active rules prove
   * (`RuleInfo.proves`), in offset order: the reference ledger. Empty in the editor's fast pass.
   */
  readonly ledger: readonly LedgerRef[];
  /**
   * Marks a reference of `ledger` as read by this rule, with what it found: a reference of a trait
   * the rule proves that it leaves unmarked reads "not checked" in the guarantee's proof. Marks are
   * kept with the rule's findings, so a run from the cache replays them.
   */
  read(ref: LedgerRef, outcome: ReadOutcome): void;
};

/**
 * The analyses a project rule reads (`ProjectRule.reads`), by id `"<plugin>/<name>"`: each as JSON
 * in the shape its publisher's package exports (`{ "errors/throws": ThrowsAnalysis }`).
 */
export type Analyses = Readonly<Record<string, Json>>;

/** Project rules decide from their JSON summaries alone, so their results can be cached. */
export type ProjectContext<O extends Options = Options, A extends Analyses = Analyses> = {
  /** The rule's options, as in `FileContext`. */
  readonly options: O;
  /**
   * The analyses the rule reads (`ProjectRule.reads`), by id, computed once per check: the rule
   * runs only when every one of them is there. `{}` for a rule that reads none.
   */
  readonly analyses: A;
  /**
   * The per-file summaries of an analysis the rule reads that its own plugin publishes, as that
   * analysis's `solve` receives them: the same map for every rule of the plugin in one check, so
   * a pack's rules share one copy of the facts instead of each keeping its own. The format of the
   * summaries is the plugin's own; a rule of another plugin reads only `analyses` (and is refused
   * here). The rule is checked again when any of these summaries changes.
   */
  analysisSummaries(id: Extract<keyof A, string>): ReadonlyMap<string, Json>;
  report(problem: {
    message: string;
    hint: string;
    location: Location;
    /** As in `ReportProblem`. */
    findingKind?: string;
    /** As in `ReportProblem`. */
    severity?: "info" | "warning";
    /** As in `ReportProblem`: against a guarantee the code states, so an error while the rule is on. */
    stated?: true;
    /**
     * As in `ReportProblem`; a rule that has only summaries names the declarations as locations
     * (the `location` of the `StatedGuarantee` they are listed as).
     */
    against?: true | readonly Location[];
    related?: readonly RelatedLocation[];
    fixes?: readonly Fix[];
  }): void;
  unknown(input: {
    message: string;
    hint: string;
    location: Location;
    /** The declarations whose proof stops here, as `against` names them. */
    against?: readonly Location[];
    /** The `facts` lines that would decide it (`Finding.needs`). */
    needs?: readonly FactNeed[];
    /** The calls no `facts` key can name (`Finding.unnamed`). */
    unnamed?: readonly UnnamedFact[];
  }): void;
  /**
   * A place the rule judged on what is known, leaving out package calls whose errors no `facts`
   * line states (`CheckResult.unstated`): not a finding, and not "not checked". The run counts
   * these places in one line, and `stateward coverage --facts` lists the lines they need.
   */
  unstated(input: {
    location: Location;
    needs?: readonly FactNeed[];
    unnamed?: readonly UnnamedFact[];
  }): void;
  /**
   * Settles a reference the rule's file side handed on (`ReadOutcome` `handed-on`), by its id and
   * trait as the summaries keep them: `decided`, `irrelevant` or `unchecked`.
   */
  read(ref: { readonly id: string; readonly trait: string }, outcome: ReadOutcome): void;
};

/**
 * A place a rule judged on what is known, leaving out package calls whose errors no `facts` line
 * states (`ProjectContext.unstated`): the lines that would state them (`needs`), and the calls no
 * key can name (`unnamed`).
 */
export type UnstatedPlace = {
  readonly ruleId: string;
  readonly location: Location;
  readonly needs?: readonly FactNeed[];
  readonly unnamed?: readonly UnnamedFact[];
};

export type FileRule<S extends OptionSpecs = OptionSpecs, G extends string = string> = {
  kind: "file";
  meta: RuleMeta<S, G>;
  check(ctx: FileContext<OptionsOf<S>>): void;
  /**
   * What the plugin's editor contributions read of this file (`EditorContributions.guarantees`,
   * `hover`), as JSON: run after `check` on the same file, cached with its findings, and handed
   * out by `projectSummaries` like a project rule's. It decides no finding: the findings are
   * `check`'s alone, so the editor's fast pass stays complete without it.
   */
  summarize?(ctx: FileContext<OptionsOf<S>>): Json | undefined;
};

/**
 * Every order of the keys of `K`, each once: what `reads` lists for a rule that types its
 * analyses (`["errors/throws"]`, or both orders of two).
 */
type EveryOrder<K extends string, All extends string = K> = [K] extends [never]
  ? []
  : K extends K
    ? [K, ...EveryOrder<Exclude<All, K>>]
    : never;

/**
 * A project rule's `reads` (`ProjectRule.reads`): any analysis ids for a rule that does not type
 * them; for a rule that names its analyses in its type (`{ "errors/throws": ThrowsAnalysis }`),
 * required and listing exactly those, so `ctx.analyses` holds every one the type promises.
 */
export type ReadsOf<A extends Analyses> = string extends keyof A
  ? {
      /**
       * The analyses this rule reads, by id `"<plugin>/<name>"` (`Plugin.analyses`): core runs
       * each once per check, however many rules read it, and passes it in
       * `ProjectContext.analyses`; the rule is checked again when one changes. Without the
       * publisher in the config's plugins, the rule reports one "not checked" finding that names
       * the missing pack.
       */
      reads?: readonly string[];
    }
  : [keyof A] extends [never]
    ? { reads?: readonly [] }
    : { reads: Readonly<EveryOrder<Extract<keyof A, string>>> };

export type ProjectRule<
  Summary extends Json = Json,
  S extends OptionSpecs = OptionSpecs,
  G extends string = string,
  A extends Analyses = Analyses,
> = ReadsOf<A> & {
  kind: "project";
  meta: RuleMeta<S, G>;
  /** Per file and cacheable, hence JSON. */
  summarize(ctx: FileContext<OptionsOf<S>>): Summary | undefined;
  check(summaries: ReadonlyMap<string, Summary>, ctx: ProjectContext<OptionsOf<S>, A>): void;
  /**
   * For `stateward plan` and `coverage`: why this rule, though on, cannot report anything in this
   * project, as a short phrase after "silent: "; undefined when it can. Only for a reason that is
   * structural and known from the summaries (a root error boundary), never "no findings".
   */
  silentReason?(
    summaries: ReadonlyMap<string, Summary>,
    ctx: {
      readonly options: OptionsOf<S>;
      /** As `ProjectContext.analysisSummaries`: empty when the analysis did not run. */
      analysisSummaries(id: Extract<keyof A, string>): ReadonlyMap<string, Json>;
    },
  ): string | undefined;
};

export type Rule = FileRule | ProjectRule;

/** A rule as a pack declares it up front: its kind and its metadata (`RuleInfo`). */
export type RuleDeclaration<S extends OptionSpecs = OptionSpecs, G extends string = string> = {
  kind: "file" | "project";
  meta: RuleInfo<S, G>;
};

/**
 * A rule whose code is loaded only when it is on (`lazyRule`): core loads it before a check
 * (`loadRules`), so a rule that is off never loads, nor what only it imports.
 */
export type LazyRule<S extends OptionSpecs = OptionSpecs, G extends string = string> = {
  kind: "lazy";
  /** What the loaded rule is. */
  ruleKind: "file" | "project";
  meta: RuleInfo<S, G>;
  /** Loads the rule's module (once) and returns the rule, as its module defines it. */
  load(): Promise<Rule>;
  /** The rule once its module is loaded (by this plugin or another instance of it), else undefined. */
  loaded(): Rule | undefined;
};

/** A rule of a plugin: its code given directly, or loaded when it is on. */
export type PluginRule = Rule | LazyRule;

/** A subset of the LSP standard semantic token types. */
export type TokenType = "class" | "function" | "variable" | "type" | "decorator" | "keyword";

/**
 * One inline hint a plugin shows in the editor, at `offset`
 * (`EditorContributions.inlayHints`). `kind` names the sort of hint, so the editor can turn each
 * sort off on its own (the `stateward.inlayHints.<kind>` setting).
 */
export type EditorHint = {
  offset: number;
  kind: string;
  label: string;
  /** Space before the label (LSP `paddingLeft`). */
  paddingLeft?: true;
  /** Markdown shown on hover: where the label comes from. */
  tooltip?: string;
};

/**
 * A refactoring a plugin offers at a place in the editor, with no finding behind it
 * (`EditorContributions.codeActions`). Core tries its edits on a copy of the code like a fix's,
 * and offers it only when they compile (`Checker.refactors`).
 */
export type EditorAction = {
  title: string;
  edits: readonly TextEdit[];
  /** Other ways to write it, in order, as a fix's `alternatives`: the first that compiles is offered. */
  alternatives?: readonly { edits: readonly TextEdit[] }[];
};

export type EditorContributions = {
  /** Returns markdown. */
  hover?(input: {
    file: string;
    offset: number;
    sourceFile: ts.SourceFile;
    types: TypeQueries;
    /**
     * The summaries a project rule produced in the last full `check` (JSON, by file), or undefined
     * when that rule did not run or no full check ran yet. The same `Map` object is handed out
     * until a full check produces different summaries, so a plugin may cache what it derives
     * from it. An analysis's id (`errors/throws`) gives the analysis's summaries, when a rule
     * read it in that check.
     */
    projectSummaries(ruleId: string): ReadonlyMap<string, Json> | undefined;
  }): string | undefined;
  tokens?(input: {
    file: string;
    sourceFile: ts.SourceFile;
    types: TypeQueries;
  }): readonly { location: Location; type: TokenType }[];
  /**
   * Inline hints for a file, from the last full check's summaries (as `hover`: no new program, so
   * it is fast enough to run on every scroll). Any order; the editor sorts them.
   */
  inlayHints?(input: {
    file: string;
    sourceFile: ts.SourceFile;
    types: TypeQueries;
    projectSummaries(ruleId: string): ReadonlyMap<string, Json> | undefined;
  }): readonly EditorHint[];
  /**
   * Refactorings for the code between offsets `start` and `end` of a file, from the last full
   * check's summaries (as `hover`). None is a fix of a finding: the editor lists them as
   * refactorings, after core has tried each.
   */
  codeActions?(input: {
    file: string;
    start: number;
    end: number;
    sourceFile: ts.SourceFile;
    types: TypeQueries;
    projectSummaries(ruleId: string): ReadonlyMap<string, Json> | undefined;
  }): readonly EditorAction[];
  /**
   * The packages the project calls and how the plugin knows their functions, from the last full
   * check's summaries (as `hover`): what `stateward deps` prints.
   */
  libraryFacts?(input: {
    projectSummaries(ruleId: string): ReadonlyMap<string, Json> | undefined;
  }): readonly LibraryUse[];
  /**
   * The guarantees stated in the project that this plugin proves, from the last full check's
   * summaries (as `hover`: no new type checking): `stateward guarantees`, and the editor's hover
   * and code lens on a marked declaration. Each is listed even when nothing uses it.
   */
  guarantees?(input: {
    projectSummaries(ruleId: string): ReadonlyMap<string, Json> | undefined;
  }): readonly StatedGuarantee[];
};

/** Where a place in a report is, as the developer reads it: a path from their folder, a 1-based line. */
export type ReportPlace = { readonly file: string; readonly line: number };

/** What a plugin's report reads (`PluginReport.run`). */
export type ReportInput = {
  /**
   * The summaries a project rule of the plugin produced in the check that ran just before, by
   * file, or undefined when that rule did not run (as in `EditorContributions.hover`).
   */
  readonly projectSummaries: (ruleId: string) => ReadonlyMap<string, Json> | undefined;
  /** Where a location is, for the text and the rows. */
  readonly place: (location: Location) => ReportPlace;
};

/** What a report gives: its rows as plain data (`--format json`), and the text to print. */
export type ReportOutput = { readonly rows: readonly Json[]; readonly text: string };

/**
 * A read-only report a plugin contributes (`Plugin.reports`), run as `stateward <name>` after a
 * check of the project. It decides no finding: it shows what the plugin's rules read.
 */
export type PluginReport = {
  /** What it shows, in one sentence: the line of `stateward --help` and `stateward <name> --help`. */
  readonly help: string;
  readonly run: (input: ReportInput) => ReportOutput;
};

/**
 * What an analysis's `summarize` reads of a file: the file and its types, and the facts about
 * packages. It reports nothing: an analysis decides no finding.
 */
export type AnalysisContext = Pick<
  FileContext,
  "file" | "sourceFile" | "types" | "facts" | "shippedFacts" | "withheldFacts"
>;

/**
 * An analysis a plugin publishes for project rules to read (`Plugin.analyses`, `ProjectRule.reads`),
 * of any pack. Core runs it once per check when a rule that is on reads it, whether or not the
 * publisher's own rules are on. Its shape is a type the publisher's package exports.
 */
export type PluginAnalysis<Summary extends Json = Json, Result extends Json = Json> = {
  /** One file in, JSON out, as a project rule's `summarize`: cached under the file's dependency fingerprint. */
  summarize(ctx: AnalysisContext): Summary | undefined;
  /** Every file's summary in (by file, in file order), the analysis out. Same summaries, same result. */
  solve(summaries: ReadonlyMap<string, Summary>): Result;
};

/** Rule ids are "<plugin name>/<rule key>". */
export type Plugin = {
  name: string;
  /** One line, shown in the docs and by `stateward init`. */
  description: string;
  rules: Readonly<Record<string, PluginRule>>;
  editor?: EditorContributions;
  /**
   * Facts about common packages that the plugin ships (stateward's facts), in the config's
   * `facts` shape: `{ rxjs: { "Observable.subscribe": { returns: { release: "unsubscribe" } } } }`.
   * Every rule reads them as `FileContext.shippedFacts`; the config's facts win over them.
   */
  facts?: PackageFactsConfig;
  /**
   * The versions of each package `facts` names that the facts were verified on, by package. A
   * project that runs another version, or one whose version is not known, does not get the
   * package's lines: a call they would name is "not checked". A package not listed here gets its
   * lines on every version.
   */
  factsVerified?: Readonly<Record<string, VerifiedFacts>>;
  /**
   * Read-only reports, by command name (kebab-case): the CLI runs each as `stateward <name>`
   * and lists it in `stateward --help`. The CLI's own commands come first: a report named like
   * one of them is not run.
   */
  reports?: Readonly<Record<string, PluginReport>>;
  /**
   * Analyses for project rules of any pack to read, by name (kebab-case); a rule reads one as
   * `"<plugin>/<name>"` (`ProjectRule.reads`).
   */
  analyses?: Readonly<Record<string, PluginAnalysis>>;
  /**
   * Test and fixture files the pack's library names in its own way (globs, as `exclude` writes
   * them), such as a framework's own fixture folder. They join the default `exclude` while the pack
   * is loaded, unless the config's own `exclude` leaves out one of `defaults.exclude`.
   */
  defaultExclude?: readonly string[];
};

/** A plugin that keeps its literal name and rule keys, as `definePlugin` returns it. */
export type PluginOf<N extends string, R extends Readonly<Record<string, PluginRule>>> = {
  name: N;
  description: string;
  rules: R;
  editor?: EditorContributions;
  facts?: PackageFactsConfig;
  factsVerified?: Readonly<Record<string, VerifiedFacts>>;
  reports?: Readonly<Record<string, PluginReport>>;
  analyses?: Readonly<Record<string, PluginAnalysis>>;
  defaultExclude?: readonly string[];
};

/** Every rule id ("<plugin>/<rule key>") a plugin type offers; any string pair for a wide `Plugin`. */
export type RuleIdOf<P extends Plugin> = P extends Plugin
  ? `${P["name"]}/${Extract<keyof P["rules"], string>}`
  : never;

/** Every group id ("<plugin>/<group>") a plugin type offers; any string pair for a wide `Plugin`. */
export type GroupIdOf<P extends Plugin> = P extends Plugin
  ? `${P["name"]}/${P["rules"][Extract<keyof P["rules"], string>]["meta"]["group"]}`
  : never;

/** `recommended`: coverage findings are info. `strict`: they are errors. */
export type Preset = (typeof PRESETS)[number];

/** What `ignores` in the config sets: how strict stateward is about `stateward-ignore` comments. */
export type IgnoreOptions = {
  /** A comment without a reason after the colon is a warning. */
  requireReason: boolean;
  /** A comment that covers nothing is reported at this level, or not at all. */
  reportUnused: "error" | "warning" | "off";
};

/**
 * One `overrides` entry, validated: settings for the files its globs match (relative to the config's
 * folder). Later entries win over earlier ones, and all win over the config's own settings.
 */
export type ConfigOverride = {
  files: readonly string[];
  /** Only set when the entry names a preset. */
  preset?: Preset;
  addons: readonly string[];
  groups: Readonly<Record<string, RuleSetting>>;
  rules: Readonly<Record<string, RuleSetting>>;
};

export type Config = {
  /**
   * The TypeScript projects to check, as absolute paths or absolute globs, in the order
   * given. Each is followed through its `references`; a file in two is checked in the first.
   */
  tsconfig: readonly string[];
  /**
   * The `tsconfig` entries exactly as the config wrote them (same order as `tsconfig`), for
   * messages; when absent, messages show `tsconfig` relative to the working folder.
   */
  tsconfigAsWritten?: readonly string[];
  include: readonly string[];
  exclude: readonly string[];
  /**
   * True when the config sets `exclude` without all of the default entries (`defaults.exclude`):
   * test and story files are then checked, which the CLI says once.
   */
  replacesDefaultExclude: boolean;
  plugins: readonly Plugin[];
  /**
   * Packages whose types are the platform, besides TypeScript's own lib and Node's types
   * (`@types/node`): `["bun-types", "@cloudflare/workers-types"]`. What they declare is read as
   * the platform's own (`TypeQueries.isPlatformName`), as Node's is. `[]` when the config adds none.
   */
  platform: readonly string[];
  /**
   * The preset that turns rules on by tier, or undefined: then only what `groups`, `rules` and
   * `addons` name is on (a plugin alone turns nothing on).
   */
  preset: Preset | undefined;
  /** Add-ons switched on, each "<plugin>/<addon>". */
  addons: readonly string[];
  /**
   * True turns on every convention rule of the loaded packs (tier `convention`) and every option
   * marked `convention`: checks of a team convention rather than facts about the code. False by
   * default; a convention rule can also be turned on alone by its id under `rules`.
   */
  conventions: boolean;
  rules: Readonly<Record<string, RuleSetting>>;
  /** A setting for every rule of a group, by "<plugin>/<group>"; an explicit `rules` entry wins over it. */
  groups: Readonly<Record<string, RuleSetting>>;
  /**
   * The options of every rule that declares some, by rule id: the config's values with the
   * defaults filled in. Set by `parseConfig`.
   */
  ruleOptions: Readonly<Record<string, Options>>;
  /**
   * When true, only the rules listed in `stateward.rollout.json` (next to the config file) run:
   * adoption one rule at a time.
   */
  rollout: boolean;
  /** Absolute folder of the config file, where `stateward.rollout.json` lives. Set by `parseConfig`. */
  configDir: string;
  /** What the developer says about packages' functions, without `"@versions"`. */
  facts: PackageFactsConfig;
  /** The range of versions each package's facts are for (`"@versions"`), by package. */
  factVersions: Readonly<Record<string, string>>;
  /** Settings for some files, in the order they apply (the later one wins). */
  overrides: readonly ConfigOverride[];
  ignores: IgnoreOptions;
  /**
   * What the config should change though it still works, one line each. Empty for most configs;
   * the CLI and the editor show them.
   */
  warnings: readonly string[];
  /**
   * What the config does that the developer may not expect, though it is valid: a rule turned on
   * in `rules` that a release made off by default. One line each; the CLI shows them as infos.
   */
  notes: readonly string[];
  /**
   * How the places stateward could not check (unknown findings) are shown: as infos (the
   * default), as warnings, or "off": left out of the list and the editor but still counted in the
   * summary, so nothing goes unchecked silently.
   */
  unknowns: UnknownsSetting;
  /**
   * The memory the stateward command may use, in MB (Node's `--max-old-space-size`), or undefined
   * to let it choose: 4 GB, or three quarters of the machine's memory if that is less. A large
   * project that runs out sets more here, which works on every system (`NODE_OPTIONS` cannot be
   * set the same way in every shell). `--max-memory` on the command line wins over it. The editor
   * extension does not read it.
   */
  maxMemory: number | undefined;
  /**
   * When a project's type checker is renewed (`CheckerStrategy`): `"auto"` (the default) follows
   * the memory plan and the live heap, `"one"` keeps one checker per project (fastest, needs the
   * most memory), `{ files: 500 }` starts a new one every 500 files, `{ heapShare: 0.6 }` starts a
   * new one when the heap holds that share of its limit. The findings are the same whichever is
   * chosen. `--slices` and `STATEWARD_SLICES` win over it. The editor extension does not read it.
   */
  slices: CheckerSetting | undefined;
  /**
   * How many more processes a check that runs out of memory may start, from 0 (stop at the first)
   * to 9; undefined means 4. A start after the first only happens while the one before saved new
   * files. `--restarts` and `STATEWARD_RESTARTS` win over it.
   */
  restarts: number | undefined;
};

export type UnknownsSetting = "info" | "warning" | "off";

/**
 * A rule's entry in the config: a severity or `"off"`, or that and the rule's options. Without a
 * type argument the options are any names and values (the runtime check judges them); `UserConfig`
 * narrows them to the rule's own declared options (see `ConfigOptionsOf` in options.ts).
 */
export type RuleConfig<O extends object = Readonly<Record<string, OptionValue>>> =
  RuleSetting | readonly [RuleSetting, O];

/**
 * The plugins a config brings, and the ones the configs it extends bring, three levels down (a
 * shared config that extends a shared config that extends a third; more is rare, and the wide
 * `ExtendedConfig` would otherwise never end).
 */
export type PluginsOf<C, Depth extends readonly unknown[] = []> = Depth["length"] extends 3
  ? never
  : C extends { plugins?: infer Own extends readonly Plugin[] }
    ? | Own[number]
      | (C extends { extends?: infer Parents extends readonly unknown[] }
          ? PluginsOf<Parents[number], [...Depth, unknown]>
          : never)
    : never;

export type UserConfig<
  P extends readonly Plugin[] = readonly Plugin[],
  E extends readonly ExtendedConfig[] = readonly ExtendedConfig[],
> = Partial<
  Omit<
    Config,
    | "plugins"
    | "configDir"
    | "rules"
    | "groups"
    | "ruleOptions"
    | "overrides"
    | "ignores"
    | "replacesDefaultExclude"
    | "tsconfig"
    | "tsconfigAsWritten"
    | "facts"
    | "factVersions"
  >
> & {
  /**
   * What the developer says about packages' functions, by package; `"@versions"` in a package's
   * lines gives the range of its versions they are for.
   */
  facts?: PackageFactsInput;
  /**
   * The tsconfig to check, relative to this file's folder (`"tsconfig.json"` by default), or several,
   * with globs: each one found is checked as its own project.
   */
  tsconfig?: string | readonly string[];
  /** Required in the file that runs, unless a config it extends brings the plugins. */
  plugins?: P;
  /**
   * Shared configs (packages that export `defineConfig({...})`), merged in order; this file wins.
   * Plugins are joined by name, `rules`, `groups` and `facts` merged per key, `addons` joined, and
   * the other keys take the last value.
   */
  extends?: E;
  /** Settings for some files; later entries win. */
  overrides?: readonly OverrideOf<P[number] | PluginsOf<E[number]>>[];
  ignores?: Partial<IgnoreOptions>;
  /**
   * Keys are the rule ids of the plugins in `plugins`, so an editor completes them; the options
   * of a rule are the ones it declares, with their types.
   */
  rules?: RuleConfigsOf<P[number] | PluginsOf<E[number]>>;
  /** Keys are the groups of the plugins in `plugins` ("<plugin>/<group>"), completed the same way. */
  groups?: GroupConfigsOf<P[number] | PluginsOf<E[number]>>;
};

/**
 * A config another one extends. Its rule and group ids are not checked in the type (they are
 * checked against the merged plugins when the config loads).
 */
export type ExtendedConfig = Partial<
  Omit<
    Config,
    | "plugins"
    | "configDir"
    | "rules"
    | "groups"
    | "ruleOptions"
    | "overrides"
    | "ignores"
    | "replacesDefaultExclude"
    | "tsconfig"
    | "tsconfigAsWritten"
    | "facts"
    | "factVersions"
  >
> & {
  tsconfig?: string | readonly string[];
  facts?: PackageFactsInput;
  plugins?: readonly Plugin[];
  extends?: readonly ExtendedConfig[];
  rules?: Readonly<Record<string, RuleConfig>>;
  groups?: Readonly<Record<string, RuleSetting>>;
  overrides?: readonly OverrideOf<Plugin>[];
  ignores?: Partial<IgnoreOptions>;
};

/** One `overrides` entry as written, with the rule and group ids of the plugins completed. */
export type OverrideOf<P extends Plugin> = {
  /** Globs relative to the config's folder, like `"src/legacy/**"`. */
  files: readonly string[];
  preset?: Preset;
  addons?: readonly string[];
  groups?: GroupConfigsOf<P>;
  /** Severities only: a rule's options are set once, in the config's own `rules`. */
  rules?: Readonly<Partial<Record<RuleIdOf<P>, RuleSetting>>>;
};

export type ParseResult<T> = { ok: true; value: T } | { ok: false; errors: readonly string[] };

/**
 * Which rules a run uses. `configured`: the config's rules, narrowed to the rollout file when
 * `rollout` is on. `all`: every rule the presets turn on, ignoring the rollout file (the plan).
 * `only`: that one rule, ignoring the rollout file (`check --rule`). `group`: the rules of one
 * group ("<plugin>/<group>") that are not off, ignoring the rollout file (`check --group`).
 */
export type RuleSelection =
  | { kind: "configured" }
  | { kind: "all" }
  | { kind: "only"; ruleId: string }
  | { kind: "group"; groupId: string };

export type HiddenFindings = { file: string; ruleId: string; count: number };

/** A finding that a `// stateward-ignore` comment covers, and the reason the comment gives ("" when it gives none). */
export type IgnoredFinding = { finding: Finding; reason: string };

export type CheckResult = {
  /** Sorted by file, start, ruleId. */
  findings: readonly Finding[];
  /** Findings of one rule in one file beyond the first 20, counted but not listed. Sorted by file, then rule id. */
  hidden: readonly HiddenFindings[];
  /**
   * Findings an ignore comment in the code covers, in the order of `findings`; they are not in
   * `findings`. Counted, never hidden: the CLI says how many. Empty when ignores are not applied.
   */
  ignored?: readonly IgnoredFinding[];
  /**
   * Findings against a stated guarantee (`Finding.guarantees`) that a rule made where the config
   * turns the rule off: they are not in `findings`, and a proof reads the guarantee as not checked
   * there, never proven (`ProofInputs.silenced`). Absent when there are none.
   */
  silenced?: readonly Finding[];
  /**
   * The reference ledger of a full check (every reference to each stated declaration, and the
   * rules' marks on them), for the proofs (`ProofInputs.ledger`); absent from the editor's fast
   * pass. Not part of the JSON output.
   */
  ledger?: Ledger;
  stats: {
    files: number;
    durationMs: number;
    /**
     * Test and story files that were checked, only counted when the config's `exclude` replaces the
     * default list (`Config.replacesDefaultExclude`).
     */
    testFiles?: number;
    /** `testFiles` by the default `exclude` pattern each one matches (the first, in list order). */
    testFilesByPattern?: Readonly<Record<string, number>>;
    /**
     * The TypeScript projects the files came from (tsconfig, absolute, and how many of the files
     * each one checked), in the order they were checked; set only when there were several.
     */
    projects?: readonly { tsconfig: string; files: number }[];
  };
  /**
   * What the run could not check as a whole, said once (not part of the JSON contract yet).
   * `missingTypes`: rules that ran where their library's types do not resolve
   * (`RuleInfo.needsTypes`), by library, rule ids sorted. `looseNulls`: the tsconfigs, absolute,
   * whose projects check without `strictNullChecks`. `unreadTestConfigs`: the test-runner configs,
   * absolute, whose test files could not be read, so those tests may be checked as code.
   * `unmatchedFacts`: the config's facts lines that name nothing in their package;
   * `factsNotChecked`: those whose package's types could not be read. Left out when there is
   * nothing to say.
   */
  notes?: CheckNotes;
  /**
   * The places rules judged on what is known, leaving out package calls whose errors no `facts`
   * line states (`ProjectContext.unstated`), sorted by file, start, rule id. Not findings: the run
   * says how many in one line, and `stateward coverage --facts` lists the lines they need. Absent
   * when there are none.
   */
  unstated?: readonly UnstatedPlace[];
};

export type CheckNotes = {
  readonly missingTypes: readonly MissingTypes[];
  readonly looseNulls: readonly string[];
  readonly unreadTestConfigs: readonly string[];
  /**
   * The config's `facts` lines whose name finds no declaration in their package's types, one
   * warning each, with the closest declared path when one is near; and those whose `throws` or
   * `rejects` fits none of the functions they name, with the kind that does.
   */
  readonly unmatchedFacts: readonly string[];
  /**
   * The config's `facts` lines whose package's types could not be read, so whether they name a
   * declaration is not known: "not checked: whether `ioredis` declares `Redis.hget`: <reason>".
   */
  readonly factsNotChecked: readonly string[];
  /**
   * The config's facts for a package that this project runs another version of than their
   * `"@versions"` says, or whose version is not known: they are not applied, one warning each.
   */
  readonly factsOutOfRange: readonly string[];
};

/** Rules that could not run because a library's types do not resolve, and the reason in words. */
export type MissingTypes = {
  readonly library: string;
  /** "React's types are not installed (install the app's dependencies)". */
  readonly reason: string;
  readonly rules: readonly string[];
};
