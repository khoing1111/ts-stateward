import { describe, expect, it } from "vitest";
import {
  analyzeStateModel,
  buildCertificate,
  checkCertificate,
  type Candidate,
  type Certificate,
  type CheckedGroup,
  type Moment,
  type MomentEnd,
  type MomentLabel,
  type OpenReason,
  type OpenVariable,
  type StateAnalysis,
  type StateClass,
  type StateModel,
  type StateRead,
  type StateWrite,
} from "../src/index.js";

/*
 * Hand-written models of real cases and known counterexamples
 *. Places are line numbers of one file.
 */

const place = (line: number) => ({ file: "/app.tsx", start: line * 100, end: line * 100 + 10 });
const one = (id: string): StateClass => ({ id, holds: "one-value" });
const many = (id: string): StateClass => ({ id, holds: "many-values" });
/** A value that holds nothing yet, as the caller marks it. */
const none = (id: string): StateClass => ({ id, holds: "one-value", empty: true });
const BOOLEAN = [none("false"), one("true")];
const NULLABLE = [none("null"), many("value")];
const TEXT = [none("empty"), many("non-empty")];

const variable = (id: string, line: number, classes: readonly StateClass[]) => ({
  id,
  name: id,
  declaredAt: place(line),
  classes,
});
const write = (name: string, classes: readonly string[] | "unknown", line: number): StateWrite => ({
  variable: name,
  value: classes === "unknown" ? { kind: "unknown" } : { kind: "classes", classes },
  at: place(line),
  trust: { kind: "typed" },
});
const moment = (
  id: string,
  line: number,
  writes: Record<string, readonly string[] | "unknown">,
  label: MomentLabel = "handler",
  endsBy: MomentEnd = "return",
): Moment => ({
  id,
  label,
  name: id,
  at: place(line),
  writes: Object.entries(writes).map(([name, classes], index) =>
    write(name, classes, line + index),
  ),
  endsBy,
});

type Parts = {
  variables: StateModel["variables"];
  initial: Record<string, readonly string[] | "unknown">;
  moments: readonly Moment[];
  reads?: readonly StateRead[];
  open?: readonly OpenVariable[];
};

/** A model whose write sites are every write of its moments, as a complete ledger gives. */
function model(parts: Parts): StateModel {
  const initial = moment("initial", 1, parts.initial);
  const all = [initial, ...parts.moments].flatMap((listed) => listed.writes);
  return {
    scope: "app.tsx#App",
    variables: parts.variables,
    initial: { id: "initial", at: initial.at, writes: initial.writes },
    moments: parts.moments,
    reads:
      parts.reads === undefined ? { kind: "not-given" } : { kind: "given", reads: parts.reads },
    open: parts.open ?? [],
    writeSites: all.map((site) => ({ variable: site.variable, at: site.at })),
  };
}

function groups(analysis: StateAnalysis): readonly CheckedGroup[] {
  if (analysis.kind !== "analyzed") throw new Error(analysis.problems.join("; "));
  return analysis.groups.map((group) => {
    if (group.kind !== "checked") throw new Error(`not checked: ${group.variables.join(",")}`);
    return group;
  });
}

function onlyGroup(stateModel: StateModel): CheckedGroup {
  const [group, ...rest] = groups(analyzeStateModel(stateModel));
  if (group === undefined || rest.length > 0) throw new Error("expected one group");
  return group;
}

const summary = (candidate: Candidate) => {
  switch (candidate.kind) {
    case "derive":
      return `derive ${candidate.variable} from ${candidate.from}`;
    case "nullable":
      return `nullable ${candidate.data} (null when ${candidate.flag}=${candidate.nullWhen})`;
    case "union":
      return `union ${candidate.table.variables.join(",")}`;
    case "keep":
      return "keep";
  }
};

// Real cases.

const disabledClean = model({
  variables: [variable("isDisabled", 1, BOOLEAN), variable("disabledText", 2, NULLABLE)],
  initial: { isDisabled: ["false"], disabledText: ["null"] },
  moments: [
    moment("disable", 10, { isDisabled: ["true"], disabledText: ["value"] }),
    moment("enable", 20, { isDisabled: ["false"], disabledText: ["null"] }),
  ],
});

const calcomReads: StateRead[] = [
  { variable: "hasDeleteErrors", guard: { kind: "always" }, at: place(300) },
  {
    variable: "deleteErrorMessage",
    guard: { kind: "when", conditions: [{ variable: "hasDeleteErrors", classes: ["true"] }] },
    at: place(354),
  },
];
const calcom = (reads: readonly StateRead[] | undefined) =>
  model({
    variables: [variable("hasDeleteErrors", 1, BOOLEAN), variable("deleteErrorMessage", 2, TEXT)],
    initial: { hasDeleteErrors: ["false"], deleteErrorMessage: ["empty"] },
    moments: [
      moment("onDeleteError", 166, { hasDeleteErrors: ["true"], deleteErrorMessage: "unknown" }),
      moment("onRetry", 147, { hasDeleteErrors: ["false"] }),
    ],
    ...(reads === undefined ? {} : { reads }),
  });

const unlocking = model({
  variables: [
    variable("isUnlocking", 50, BOOLEAN),
    variable("error", 51, [one("undefined"), many("value")]),
  ],
  initial: { isUnlocking: ["false"], error: ["undefined"] },
  moments: [
    moment("unlock", 60, { isUnlocking: ["true"], error: ["undefined"] }),
    moment("unlock-failed", 65, { isUnlocking: ["false"], error: ["value"] }, "handler", "await"),
    moment("unlock-done", 63, { isUnlocking: ["false"] }, "handler", "await"),
  ],
});

describe("real cases", () => {
  it("isDisabled and disabledText set together: derive the flag, one suggestion", () => {
    const group = onlyGroup(disabledClean);
    expect(group.reachable).toEqual([
      ["false", "null"],
      ["true", "value"],
    ]);
    expect(group.unreachable).toEqual([
      ["false", "value"],
      ["true", "null"],
    ]);
    expect(group.basis).toEqual({ set: "reachable", why: { kind: "no-contradicting-write" } });
    expect(
      group.relations.dependencies.map((dependency) => `${dependency.from}->${dependency.to}`),
    ).toEqual(["isDisabled->disabledText", "disabledText->isDisabled"]);
    expect(group.suggestions.map(summary)).toEqual(["derive isDisabled from disabledText"]);
    expect(group.suggestions[0]?.cost).toEqual({
      behaviourChanges: 0,
      unreachableLeft: 0,
      sitesEdited: 3,
      typeSize: 3,
    });
  });

  it("cal.com: line 147 is a contradicting write, its repair looks the same, the repair is suggested", () => {
    const group = onlyGroup(calcom(calcomReads));
    expect(group.unreachable).toEqual([]);
    expect(group.basis).toEqual({
      set: "settled",
      tuples: [
        ["false", "empty"],
        ["true", "empty"],
        ["true", "non-empty"],
      ],
      contradicting: [
        {
          moment: "onRetry",
          at: place(147),
          from: ["true", "non-empty"],
          to: ["false", "non-empty"],
          repair: ["false", "empty"],
          looks: "same",
        },
      ],
    });
    expect(group.relations.exclusions).toEqual([
      { a: "hasDeleteErrors", aRest: "true", b: "deleteErrorMessage", bRest: "empty" },
    ]);
    expect(group.suggestions.map(summary)).toEqual([
      "nullable deleteErrorMessage (null when hasDeleteErrors=false)",
      "keep",
    ]);
    expect(
      group.suggestions.map((candidate) => candidate.changes.map((change) => change.moment)),
    ).toEqual([["onRetry"], ["onRetry"]]);
  });

  it("cal.com: when the message is shown unguarded, the repair shows differently and nothing is suggested", () => {
    const shown: StateRead[] = [
      { variable: "deleteErrorMessage", guard: { kind: "always" }, at: place(354) },
    ];
    const group = onlyGroup(calcom(shown));
    expect(group.basis).toEqual({
      set: "reachable",
      why: { kind: "repair-shows-differently", moment: "onRetry", read: place(354) },
    });
    expect(group.suggestions).toEqual([]);
  });

  it("react-admin: a closed dialog with the default colour only the initial values hold is no claim", () => {
    const colors = model({
      variables: [
        variable("showDialog", 1, BOOLEAN),
        variable("colorType", 2, [one("font"), one("background")]),
      ],
      initial: { showDialog: ["false"], colorType: ["font"] },
      moments: [
        moment("display", 10, { showDialog: ["true"], colorType: ["font", "background"] }),
        moment("close", 20, { showDialog: ["false"] }),
      ],
    });
    const group = onlyGroup(colors);
    expect(group.basis).toEqual({ set: "reachable", why: { kind: "no-repair", moment: "close" } });
    expect(group.suggestions).toEqual([]);
  });

  it("cal.com without reads: the contradicting write is reported as such", () => {
    const group = onlyGroup(calcom(undefined));
    expect(
      group.basis.set === "settled"
        ? group.basis.contradicting.map((contradictingWrite) => contradictingWrite.looks)
        : [],
    ).toEqual(["reads-not-given"]);
  });

  it("isUnlocking and error: (true, error) is unreachable and the states become one union", () => {
    const group = onlyGroup(unlocking);
    expect(group.unreachable).toEqual([["true", "value"]]);
    expect(group.relations.exclusions).toEqual([
      { a: "isUnlocking", aRest: "false", b: "error", bRest: "undefined" },
    ]);
    expect(group.suggestions.map(summary)).toEqual(["union isUnlocking,error"]);
    const [union] = group.suggestions;
    expect(union?.kind === "union" ? union.table.cases : []).toEqual([
      {
        name: "isUnlocking=false,error=undefined",
        fields: [],
        computed: [
          { variable: "isUnlocking", class: "false" },
          { variable: "error", class: "undefined" },
        ],
      },
      {
        name: "isUnlocking=false,error=value",
        fields: [{ variable: "error", classes: ["value"] }],
        computed: [{ variable: "isUnlocking", class: "false" }],
      },
      {
        name: "isUnlocking=true,error=undefined",
        fields: [],
        computed: [
          { variable: "isUnlocking", class: "true" },
          { variable: "error", class: "undefined" },
        ],
      },
    ]);
  });
});

// Counterexamples to a too-coarse model.

const dialog = (moments: readonly Moment[], open: readonly OpenVariable[] = []) =>
  model({
    variables: [variable("open", 1, BOOLEAN), variable("item", 2, NULLABLE)],
    initial: { open: ["false"], item: ["null"] },
    moments,
    open,
  });
const show = moment("show", 10, { open: ["true"], item: ["value"] });
const hide = moment("hide", 20, { open: ["false"], item: ["null"] });

describe("counterexamples to a too-coarse model", () => {
  it("a throw after a write ends a moment: the extra tuple is reachable and nothing is derived", () => {
    const group = onlyGroup(
      dialog([show, hide, moment("show-throws", 30, { open: ["true"] }, "handler", "throw")]),
    );
    expect(group.reachable).toContainEqual(["true", "null"]);
    expect(group.basis).toEqual({
      set: "reachable",
      why: { kind: "no-repair", moment: "show-throws" },
    });
    expect(group.suggestions.map((candidate) => candidate.kind)).not.toContain("derive");
  });

  it("a transition splits a moment: every combination is reachable and nothing is claimed", () => {
    const group = onlyGroup(
      dialog([
        moment("show", 10, { open: ["true"] }, "handler", "run-end"),
        moment("show-transition", 12, { item: ["value"] }, "handler", "callback"),
        hide,
      ]),
    );
    expect(group.unreachable).toEqual([]);
    expect(group.suggestions).toEqual([]);
  });

  it("an effect cleanup that writes is a moment: its tuple is reachable and it contradicts", () => {
    const group = onlyGroup(
      dialog([
        moment("subscribe", 10, { open: ["true"], item: ["value"] }, "effect"),
        moment("unsubscribe", 15, { open: ["false"] }, "cleanup"),
      ]),
    );
    expect(group.reachable).toContainEqual(["false", "value"]);
    expect(
      group.basis.set === "settled"
        ? group.basis.contradicting.map((contradictingWrite) => contradictingWrite.moment)
        : [],
    ).toEqual(["unsubscribe"]);
  });

  const reasons: readonly OpenReason[] = [
    "value-mutated",
    "value-escapes",
    "updater",
    "setter-handed-out",
  ];
  it.each(reasons)(
    "an open variable (%s) is written by an unknown moment, which is never repaired",
    (reason) => {
      expect(onlyGroup(dialog([show, hide])).suggestions.map(summary)).toEqual([
        "derive open from item",
      ]);
      const group = onlyGroup(dialog([show, hide], [{ variable: "item", reason, at: place(40) }]));
      expect(group.unreachable).toEqual([]);
      expect(group.basis.set).toBe("reachable");
      expect(group.suggestions).toEqual([]);
    },
  );

  it("two booleans always written together: the tie is broken by kind, then declaration order", () => {
    const group = onlyGroup(
      model({
        variables: [variable("a", 1, BOOLEAN), variable("b", 2, BOOLEAN)],
        initial: { a: ["false"], b: ["false"] },
        moments: [
          moment("on", 10, { a: ["true"], b: ["true"] }),
          moment("off", 20, { a: ["false"], b: ["false"] }),
        ],
      }),
    );
    expect(group.suggestions.map(summary)).toEqual(["derive b from a", "derive a from b"]);
    expect(group.suggestions[0]?.cost).toEqual(group.suggestions[1]?.cost);
  });
});

describe("constants", () => {
  // plane: `isSearching` starts false and every write sets it to false again.
  const searching = (writes: readonly string[]) =>
    model({
      variables: [variable("isLoading", 1, BOOLEAN), variable("isSearching", 2, BOOLEAN)],
      initial: { isLoading: ["false"], isSearching: ["false"] },
      moments: [
        moment("handleSearch", 10, { isLoading: ["true"] }),
        moment("finally", 20, { isSearching: writes, isLoading: ["false"] }),
      ],
    });

  it("a state every write keeps at its initial value takes part in no relation", () => {
    const group = onlyGroup(searching(["false"]));
    expect(group.variables).toEqual(["isLoading"]);
    expect(group.suggestions).toEqual([]);
    expect(checkCertificate(certificateOf(searching(["false"])))).toEqual({ kind: "accepted" });
  });

  it("a state that a write changes stays in its group", () => {
    expect(onlyGroup(searching(["true"])).variables).toEqual(["isLoading", "isSearching"]);
  });
});

describe("groups, the cap and the model's problems", () => {
  it("variables never written together are separate groups", () => {
    const analysis = analyzeStateModel(
      model({
        variables: [variable("a", 1, BOOLEAN), variable("b", 2, BOOLEAN)],
        initial: { a: ["false"], b: ["false"] },
        moments: [moment("toggleA", 10, { a: "unknown" }), moment("toggleB", 20, { b: "unknown" })],
      }),
    );
    expect(groups(analysis).map((checkedGroup) => checkedGroup.variables)).toEqual([["a"], ["b"]]);
  });

  it("a group over the cap is not checked, with the reason", () => {
    const classes = Array.from({ length: 20 }, (_, index) => one(`c${String(index)}`));
    const wide = model({
      variables: ["x", "y", "z"].map((id, index) => variable(id, index + 1, classes)),
      initial: { x: ["c0"], y: ["c0"], z: ["c0"] },
      moments: [moment("set", 10, { x: "unknown", y: "unknown", z: "unknown" })],
    });
    const analysis = analyzeStateModel(wide);
    expect(analysis.kind === "analyzed" ? analysis.groups : []).toEqual([
      {
        kind: "not-checked",
        variables: ["x", "y", "z"],
        reason: { kind: "over-cap", combinations: 8000, cap: 4096 },
      },
    ]);
    const small = analyzeStateModel(disabledClean, { maxCombinations: 3 });
    expect(
      small.kind === "analyzed" ? small.groups.map((groupResult) => groupResult.kind) : [],
    ).toEqual(["not-checked"]);
  });

  it("lists the problems of a model that does not hold together", () => {
    const broken: StateModel = {
      ...disabledClean,
      moments: [
        ...disabledClean.moments,
        moment("bad", 30, { isDisabled: ["maybe"], missing: ["true"] }),
      ],
      writeSites: [...disabledClean.writeSites, { variable: "isDisabled", at: place(99) }],
    };
    expect(analyzeStateModel(broken)).toEqual({
      kind: "invalid-model",
      scope: "app.tsx#App",
      problems: [
        "moment bad: isDisabled has no class maybe",
        "moment bad: no variable missing",
        "write site of isDisabled at /app.tsx:9900 is in no moment",
      ],
    });
  });
});

/** The same model with every list reversed. */
function reversed(stateModel: StateModel): StateModel {
  return {
    ...stateModel,
    variables: [...stateModel.variables].reverse(),
    initial: { ...stateModel.initial, writes: [...stateModel.initial.writes].reverse() },
    moments: [...stateModel.moments]
      .reverse()
      .map((listedMoment) => ({ ...listedMoment, writes: [...listedMoment.writes].reverse() })),
    reads:
      stateModel.reads.kind === "given"
        ? { kind: "given", reads: [...stateModel.reads.reads].reverse() }
        : stateModel.reads,
    open: [...stateModel.open].reverse(),
    writeSites: [...stateModel.writeSites].reverse(),
  };
}

const CASES: Readonly<Record<string, StateModel>> = {
  disabledClean,
  calcom: calcom(calcomReads),
  unlocking,
  cleanup: dialog([
    moment("subscribe", 10, { open: ["true"], item: ["value"] }, "effect"),
    moment("unsubscribe", 15, { open: ["false"] }, "cleanup"),
  ]),
  open: dialog([show, hide], [{ variable: "item", reason: "setter-handed-out", at: place(40) }]),
};

describe("determinism", () => {
  it.each(Object.keys(CASES))("%s: same input, same output, in any input order", (name) => {
    const stateModel = CASES[name];
    if (stateModel === undefined) throw new Error(name);
    const first = JSON.stringify(analyzeStateModel(stateModel));
    expect(JSON.stringify(analyzeStateModel(stateModel))).toBe(first);
    expect(JSON.stringify(analyzeStateModel(reversed(stateModel)))).toBe(first);
  });
});

function certificateOf(stateModel: StateModel): Certificate {
  return buildCertificate(stateModel, onlyGroup(stateModel));
}

describe("the kernel", () => {
  it.each(Object.keys(CASES))("accepts the certificate of %s", (name) => {
    const stateModel = CASES[name];
    if (stateModel === undefined) throw new Error(name);
    expect(checkCertificate(certificateOf(stateModel))).toEqual({ kind: "accepted" });
  });

  const checksOf = (cert: Certificate) => {
    const result = checkCertificate(cert);
    return result.kind === "rejected"
      ? [...new Set(result.failures.map((kernelFailure) => kernelFailure.check))]
      : [];
  };

  it("rejects a table with a tuple missing", () => {
    const cert = certificateOf(unlocking);
    expect(checksOf({ ...cert, tuples: cert.tuples.slice(0, -1) })).toContain("fixpoint");
  });

  it("rejects a table padded with a tuple no moment reaches", () => {
    const cert = certificateOf(disabledClean);
    const padded = cert.claim.relations.outside[0];
    if (padded === undefined) throw new Error("expected a tuple outside the table");
    const relations = {
      ...cert.claim.relations,
      outside: cert.claim.relations.outside.slice(1),
      dependencies: [],
    };
    expect(
      checksOf({
        ...cert,
        tuples: [...cert.tuples, padded],
        claim: { set: "reachable", relations },
        candidate: { kind: "none" },
      }),
    ).toEqual(["fixpoint"]);
  });

  it("rejects a candidate whose fields do not name its variables", () => {
    const cert = certificateOf(disabledClean);
    const { candidate } = cert;
    if (candidate.kind !== "derive") throw new Error("expected derive");
    expect(checksOf({ ...cert, candidate: { ...candidate, from: candidate.variable } })).toEqual([
      "candidate",
    ]);
  });

  it("rejects a nullable candidate whose flag value for the missing data is wrong", () => {
    const cert = certificateOf(calcom(calcomReads));
    const { candidate } = cert;
    if (candidate.kind !== "nullable") throw new Error("expected nullable");
    expect(checksOf(cert)).toEqual([]);
    expect(checksOf({ ...cert, candidate: { ...candidate, nullWhen: "true" } })).toEqual([
      "candidate",
    ]);
  });

  it("covers a replaced write only through a later write a moment makes", () => {
    const cert = certificateOf(disabledClean);
    const [site] = cert.writeSites;
    if (site === undefined) throw new Error("expected a write site");
    const before = { ...site.at, start: site.at.start - 50, end: site.at.start - 40 };
    const replaced = { variable: site.variable, at: before, overriddenBy: site.at };
    expect(checksOf({ ...cert, writeSites: [...cert.writeSites, replaced] })).toEqual([]);
    const nowhere = { ...replaced, overriddenBy: place(6) };
    expect(checksOf({ ...cert, writeSites: [...cert.writeSites, nowhere] })).toEqual(["coverage"]);
    const itself = { ...replaced, overriddenBy: replaced.at };
    expect(checksOf({ ...cert, writeSites: [...cert.writeSites, itself] })).toEqual(["coverage"]);
    const earlier = { ...replaced, at: { ...site.at, start: site.at.start + 1 } };
    expect(
      checksOf({
        ...cert,
        writeSites: [...cert.writeSites, { ...earlier, overriddenBy: site.at }],
      }),
    ).toEqual(["coverage"]);
    const otherFile = { ...replaced, overriddenBy: { ...site.at, file: "/other.tsx" } };
    expect(checksOf({ ...cert, writeSites: [...cert.writeSites, otherFile] })).toEqual([
      "coverage",
    ]);
  });

  it("rejects a wrong claim", () => {
    const cert = certificateOf(disabledClean);
    const relations = { ...cert.claim.relations, outside: [] };
    expect(checksOf({ ...cert, claim: { set: "reachable", relations } })).toEqual(["claim"]);
    const dependencies = cert.claim.relations.dependencies.map((dependency) => ({
      ...dependency,
      table: dependency.table.map((row) => ({ ...row, to: row.to === "true" ? "false" : row.to })),
    }));
    expect(
      checksOf({
        ...cert,
        claim: { set: "reachable", relations: { ...cert.claim.relations, dependencies } },
      }),
    ).toEqual(["claim"]);
  });

  it("rejects an uncovered write and an open variable without its unknown moment", () => {
    const cert = certificateOf(CASES.open ?? disabledClean);
    expect(
      checksOf({ ...cert, writeSites: [...cert.writeSites, { variable: "open", at: place(77) }] }),
    ).toEqual(["coverage"]);
    expect(
      checksOf({ ...cert, moments: cert.moments.filter((listed) => listed.label !== "unknown") }),
    ).toContain("coverage");
  });

  it("rejects a wrong repair and a repair of a write that never leaves the table", () => {
    const cert = certificateOf(calcom(calcomReads));
    if (cert.claim.set !== "settled") throw new Error("expected a settled claim");
    const wrong = {
      ...cert.claim,
      contradicting: [{ moment: "onRetry", repair: ["true", "empty"] }],
    };
    expect(checksOf({ ...cert, claim: wrong })).toContain("repair");
    const never = {
      ...cert.claim,
      contradicting: [{ moment: "onDeleteError", repair: ["true", "empty"] }],
    };
    expect(checksOf({ ...cert, claim: never })).toContain("repair");
  });

  it("rejects a candidate whose table does not hold", () => {
    const cert = certificateOf(disabledClean);
    const { candidate } = cert;
    if (candidate.kind !== "derive") throw new Error("expected derive");
    const computesData = {
      ...candidate,
      table: {
        ...candidate.table,
        cases: candidate.table.cases.map((candidateCase) => ({
          ...candidateCase,
          fields: [],
          computed: [
            ...candidateCase.computed,
            ...candidateCase.fields.map((field) => ({
              variable: field.variable,
              class: field.classes[0] ?? "",
            })),
          ],
        })),
      },
    };
    expect(checksOf({ ...cert, candidate: computesData })).toEqual(["candidate"]);
    const wrongStart = {
      ...candidate,
      table: { ...candidate.table, initial: ["disabledText=value"] },
    };
    expect(checksOf({ ...cert, candidate: wrongStart })).toEqual(["candidate"]);
  });
});

/** A small deterministic generator (mulberry32), so the random models are the same on every run. */
function random(seed: number): (count: number) => number {
  let state = seed;
  return (count) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296) * count);
  };
}

function randomModel(seed: number): StateModel {
  const pick = random(seed);
  const domains = [BOOLEAN, NULLABLE, TEXT, [one("a"), one("b"), many("c")]];
  const variables = Array.from({ length: 2 + pick(2) }, (_, index) =>
    variable(`v${String(index)}`, index + 1, domains[pick(domains.length)] ?? BOOLEAN),
  );
  const classesOf = (index: number) =>
    variables[index]?.classes.map((stateClass) => stateClass.id) ?? [];
  const value = (index: number): readonly string[] | "unknown" => {
    const classes = classesOf(index);
    return pick(5) === 0 ? "unknown" : [classes[pick(classes.length)] ?? ""];
  };
  const moments = Array.from({ length: 1 + pick(4) }, (_, momentIndex) => {
    const writes: Record<string, readonly string[] | "unknown"> = {};
    variables.forEach((declared, index) => {
      if (pick(3) > 0) writes[declared.id] = value(index);
    });
    return moment(`m${String(momentIndex)}`, 10 * (momentIndex + 1), writes);
  });
  const initial: Record<string, readonly string[] | "unknown"> = {};
  variables.forEach((declared, index) => {
    initial[declared.id] = [classesOf(index)[0] ?? ""];
  });
  const reads = variables.map((declared, index): StateRead => ({
    variable: declared.id,
    guard:
      pick(2) === 0
        ? { kind: "always" }
        : {
            kind: "when",
            conditions: [
              {
                variable: `v${String((index + 1) % variables.length)}`,
                classes: [classesOf((index + 1) % variables.length)[1] ?? ""],
              },
            ],
          },
    at: place(200 + index),
  }));
  const open: OpenVariable[] =
    pick(4) === 0 ? [{ variable: "v0", reason: "setter-handed-out", at: place(300) }] : [];
  return model({ variables, initial, moments, reads, open });
}

/** The reachable set by brute force over whole-model tuples, projected on a group's variables. */
function bruteForceReachable(stateModel: StateModel, members: readonly string[]): string[] {
  const ids = stateModel.variables.map((declared) => declared.id);
  const all = (name: string) =>
    stateModel.variables
      .find((declared) => declared.id === name)
      ?.classes.map((stateClass) => stateClass.id) ?? [];
  const apply = (tuple: readonly string[], writes: readonly StateWrite[]): string[][] =>
    writes.reduce<string[][]>(
      (tuples, written) =>
        tuples.flatMap((tuple) =>
          (written.value.kind === "unknown" ? all(written.variable) : written.value.classes).map(
            (classId) =>
              tuple.map((current, index) => (ids[index] === written.variable ? classId : current)),
          ),
        ),
      [[...tuple]],
    );
  const moments = [
    ...stateModel.moments.map((listedMoment) => listedMoment.writes),
    ...stateModel.open.map((openVariable) => [write(openVariable.variable, "unknown", 0)]),
  ];
  const seen = new Map<string, string[]>();
  const queue = apply(
    ids.map(() => ""),
    stateModel.initial.writes,
  );
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    if (seen.has(JSON.stringify(next))) continue;
    seen.set(JSON.stringify(next), next);
    for (const writes of moments) queue.push(...apply(next, writes));
  }
  const project = (tuple: readonly string[]) =>
    JSON.stringify(members.map((name) => tuple[ids.indexOf(name)]));
  return [...new Set([...seen.values()].map(project))].sort();
}

describe("random models", () => {
  it("the reachable set matches brute force, every certificate is accepted, and the result does not depend on input order", () => {
    let candidates = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const stateModel = randomModel(seed);
      const analysis = analyzeStateModel(stateModel);
      expect(JSON.stringify(analyzeStateModel(reversed(stateModel)))).toBe(
        JSON.stringify(analysis),
      );
      for (const group of groups(analysis)) {
        candidates += group.suggestions.length;
        expect(group.reachable.map((tuple) => JSON.stringify(tuple)).sort()).toEqual(
          bruteForceReachable(stateModel, group.variables),
        );
        expect(
          checkCertificate(buildCertificate(stateModel, group)),
          `seed ${String(seed)}`,
        ).toEqual({
          kind: "accepted",
        });
      }
    }
    // The generator reaches the candidates, so the table checks above are exercised.
    expect(candidates).toBeGreaterThan(50);
  });
});
