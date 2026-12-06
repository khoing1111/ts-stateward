/*
 * Candidates and their ranking. Each
 * candidate is a new type for some variables of a group with a table from the set's tuples to its
 * cases; the kernel's table checks (P0 to P4) run on every candidate before it is ranked.
 */
import { checkCandidateTable } from "./kernel.js";
import { at, type IndexedModel } from "./normalize.js";
import { decode, type Group } from "./reachable.js";
import type { Contradiction, IndexedRelations } from "./relations.js";
import type {
  Candidate,
  CandidateCase,
  CandidateCost,
  CandidateTable,
  StateTuple,
} from "./types.js";

export type CandidateContext = {
  model: IndexedModel;
  group: Group;
  /** The set the candidates are built on: the reachable or the settled set. */
  codes: readonly number[];
  start: readonly number[];
  contradicting: readonly Contradiction[];
  relations: IndexedRelations;
  suggestions: number;
};

const KIND_ORDER: Readonly<Record<Candidate["kind"], number>> = {
  derive: 0,
  nullable: 1,
  union: 2,
  keep: 3,
};

type Ranked = { candidate: Candidate; declaration: readonly number[] };

function helpers(context: CandidateContext) {
  const { model, group } = context;
  const variable = (slot: number) => at(model.variables, at(group.members, slot));
  const classOf = (slot: number, value: number) => at(variable(slot).classes, value);
  const many = (slot: number) =>
    variable(slot).classes.filter((stateClass) => stateClass.holds === "many-values").length;
  const tuples = context.codes.map((code) => decode(group, code));
  const toIds = (slots: readonly number[], tuple: readonly number[]): StateTuple =>
    slots.map((slot) => classOf(slot, at(tuple, slot)).id);
  const caseName = (slots: readonly number[], tuple: readonly number[]): string =>
    slots.map((slot) => `${variable(slot).id}=${classOf(slot, at(tuple, slot)).id}`).join(",");
  return { variable, classOf, many, tuples, toIds, caseName };
}

/** Ranked candidates for one group: at most `suggestions`, best first; none when nothing to fix. */
export function candidatesOf(context: CandidateContext): Candidate[] {
  const { model, group, relations, contradicting } = context;
  const view = helpers(context);
  const slots = group.members.map((_, slot) => slot);
  const currentWaste = group.size - context.codes.length;
  if (relations.outside.length === 0 && contradicting.length === 0) return [];

  const changes = contradicting.map((contradiction) => ({
    moment: contradiction.moment.id,
    at: contradiction.moment.at,
  }));
  const restSize = (touched: readonly number[]): number =>
    slots
      .filter((slot) => !touched.includes(slot))
      .reduce((count, slot) => count * at(group.dims, slot), 1);
  const restTypeSize = (touched: readonly number[]): number =>
    slots
      .filter((slot) => !touched.includes(slot))
      .reduce((count, slot) => count + at(group.dims, slot) + view.many(slot), 0);
  const casesSize = (cases: readonly CandidateCase[]): number =>
    cases.reduce((count, candidateCase) => count + 1 + candidateCase.fields.length, 0);
  const sitesFor = (edited: readonly number[]): number => {
    const ids = new Set(edited.map((slot) => view.variable(slot).id));
    const writes = [model.initial, ...model.moments.filter((moment) => moment.label !== "unknown")]
      .flatMap((moment) => moment.sources)
      .filter((write) => ids.has(write.variable)).length;
    const open = model.open.filter((openVariable) => ids.has(openVariable.variable)).length;
    const elsewhere = contradicting.filter(
      (contradiction) => !contradiction.moment.sources.some((write) => ids.has(write.variable)),
    ).length;
    return writes + open + elsewhere;
  };
  const initialCases = (touched: readonly number[], caseOf: (tuple: readonly number[]) => string) =>
    [...new Set(context.start.map((code) => caseOf(decode(group, code))))].sort();
  const tableOf = (
    touched: readonly number[],
    cases: readonly CandidateCase[],
    caseOf: (tuple: readonly number[]) => string,
  ): CandidateTable => {
    const encoding = new Map<string, { tuple: StateTuple; case: string }>();
    for (const tuple of view.tuples) {
      const ids = view.toIds(touched, tuple);
      encoding.set(JSON.stringify(ids), { tuple: ids, case: caseOf(tuple) });
    }
    return {
      variables: touched.map((slot) => view.variable(slot).id),
      cases,
      encoding: [...encoding.values()],
      initial: initialCases(touched, caseOf),
    };
  };
  const cost = (
    touched: readonly number[],
    newValues: number,
    sites: number,
    typeSize: number,
  ): CandidateCost => ({
    behaviourChanges: contradicting.length,
    unreachableLeft: newValues * restSize(touched) - context.codes.length,
    sitesEdited: sites,
    typeSize,
  });
  const common: { claim: "same-combinations"; changes: Candidate["changes"] } = {
    claim: "same-combinations",
    changes,
  };

  const ranked: Ranked[] = [];

  // Derive: `to` is fixed by `from` and only takes one-value classes.
  for (const dependency of relations.dependencies) {
    const { from, to } = dependency;
    if (!dependency.table.every(([, value]) => view.classOf(to, value).holds === "one-value"))
      continue;
    const touched = [from, to].sort((left, right) => left - right);
    const cases = dependency.table.map(([value, fixed]): CandidateCase => {
      const fromClass = view.classOf(from, value);
      const stored = fromClass.holds === "many-values";
      return {
        name: `${view.variable(from).id}=${fromClass.id}`,
        fields: stored ? [{ variable: view.variable(from).id, classes: [fromClass.id] }] : [],
        computed: [
          ...(stored ? [] : [{ variable: view.variable(from).id, class: fromClass.id }]),
          { variable: view.variable(to).id, class: view.classOf(to, fixed).id },
        ],
      };
    });
    const caseOf = (tuple: readonly number[]) =>
      `${view.variable(from).id}=${view.classOf(from, at(tuple, from)).id}`;
    ranked.push({
      candidate: {
        ...common,
        kind: "derive",
        variable: view.variable(to).id,
        from: view.variable(from).id,
        table: tableOf(touched, cases, caseOf),
        cost: cost(
          touched,
          at(group.dims, from),
          sitesFor([to]),
          at(group.dims, from) + view.many(from) + restTypeSize(touched),
        ),
      },
      declaration: [from, to],
    });
  }

  // Nullable: a two-class flag whose rest class (the initial one) fixes the data to one value.
  for (const flag of slots) {
    const flagClasses = view.variable(flag).classes;
    if (
      flagClasses.length !== 2 ||
      flagClasses.some((stateClass) => stateClass.holds !== "one-value")
    )
      continue;
    for (const data of slots) {
      if (data === flag) continue;
      for (const nullWhen of [0, 1]) {
        const other = 1 - nullWhen;
        const atRest = view.tuples.filter((tuple) => at(tuple, flag) === nullWhen);
        const away = view.tuples.filter((tuple) => at(tuple, flag) === other);
        const restData = [...new Set(atRest.map((tuple) => at(tuple, data)))];
        const [fixed] = restData;
        const initialAtRest = context.start.every(
          (code) => at(decode(group, code), flag) === nullWhen,
        );
        if (
          fixed === undefined ||
          restData.length !== 1 ||
          away.length === 0 ||
          !initialAtRest ||
          view.classOf(data, fixed).holds !== "one-value"
        ) {
          continue;
        }
        const touched = [flag, data].sort((left, right) => left - right);
        const dataClasses = [...new Set(away.map((tuple) => at(tuple, data)))].sort(
          (left, right) => left - right,
        );
        const cases: CandidateCase[] = [
          {
            name: "null",
            fields: [],
            computed: [
              { variable: view.variable(flag).id, class: view.classOf(flag, nullWhen).id },
              { variable: view.variable(data).id, class: view.classOf(data, fixed).id },
            ],
          },
          {
            name: "object",
            fields: [
              {
                variable: view.variable(data).id,
                classes: dataClasses.map((value) => view.classOf(data, value).id),
              },
            ],
            computed: [{ variable: view.variable(flag).id, class: view.classOf(flag, other).id }],
          },
        ];
        const caseOf = (tuple: readonly number[]) =>
          at(tuple, flag) === nullWhen ? "null" : "object";
        ranked.push({
          candidate: {
            ...common,
            kind: "nullable",
            flag: view.variable(flag).id,
            nullWhen: view.classOf(flag, nullWhen).id,
            data: view.variable(data).id,
            table: tableOf(touched, cases, caseOf),
            cost: cost(
              touched,
              1 + dataClasses.length,
              sitesFor(touched),
              casesSize(cases) + restTypeSize(touched),
            ),
          },
          declaration: [flag, data],
        });
      }
    }
  }

  // Union: exclusive variables become one state with a case per combination they reach.
  for (const touched of unionSets(context)) {
    const projected = new Map<string, readonly number[]>();
    for (const tuple of view.tuples) projected.set(view.caseName(touched, tuple), tuple);
    const cases = [...projected.entries()].map(([name, tuple]): CandidateCase => ({
      name,
      fields: touched
        .filter((slot) => view.classOf(slot, at(tuple, slot)).holds === "many-values")
        .map((slot) => ({
          variable: view.variable(slot).id,
          classes: [view.classOf(slot, at(tuple, slot)).id],
        })),
      computed: touched
        .filter((slot) => view.classOf(slot, at(tuple, slot)).holds === "one-value")
        .map((slot) => ({
          variable: view.variable(slot).id,
          class: view.classOf(slot, at(tuple, slot)).id,
        })),
    }));
    ranked.push({
      candidate: {
        ...common,
        kind: "union",
        table: tableOf(touched, cases, (tuple) => view.caseName(touched, tuple)),
        cost: cost(
          touched,
          cases.length,
          sitesFor(touched),
          casesSize(cases) + restTypeSize(touched),
        ),
      },
      declaration: touched,
    });
  }

  // Keep: the variables stay; only the contradicting writes get their repair.
  if (contradicting.length > 0) {
    ranked.push({
      candidate: {
        ...common,
        kind: "keep",
        cost: {
          behaviourChanges: contradicting.length,
          unreachableLeft: currentWaste,
          sitesEdited: contradicting.length,
          typeSize: restTypeSize([]),
        },
      },
      declaration: [],
    });
  }

  const initialTuples = context.start.map((code) => view.toIds(slots, decode(group, code)));
  for (const { candidate } of ranked) {
    const failures = checkCandidateTable({
      variables: group.members.map((variable) => at(model.variables, variable)),
      tuples: view.tuples.map((tuple) => view.toIds(slots, tuple)),
      initial: initialTuples,
      contradicting: contradicting.map((contradiction) => contradiction.moment.id),
      candidate,
    });
    if (failures.length > 0) {
      throw new Error(
        `state model: a ${candidate.kind} candidate fails its table checks: ${failures.join("; ")}`,
      );
    }
  }
  return rank(
    ranked.filter(
      (entry) =>
        entry.candidate.kind === "keep" || entry.candidate.cost.unreachableLeft < currentWaste,
    ),
    context.suggestions,
  );
}

/** The exclusive pairs, and the whole group when every pair is exclusive around the same rests. */
function unionSets(context: CandidateContext): number[][] {
  const { exclusions } = context.relations;
  const pairs = [
    ...new Map(
      exclusions.map((exclusion) => [
        `${String(exclusion.a)},${String(exclusion.b)}`,
        [exclusion.a, exclusion.b],
      ]),
    ).values(),
  ];
  const size = context.group.members.length;
  if (size <= 2) return pairs;
  const rest = new Map<number, number>();
  const sameRest = (slot: number, value: number): boolean => {
    const known = rest.get(slot);
    rest.set(slot, value);
    return known === undefined || known === value;
  };
  const consistent = exclusions.every(
    (exclusion) => sameRest(exclusion.a, exclusion.aRest) && sameRest(exclusion.b, exclusion.bRest),
  );
  const everyPair = pairs.length === (size * (size - 1)) / 2;
  return consistent && everyPair ? [...pairs, context.group.members.map((_, slot) => slot)] : pairs;
}

const COUNTS: readonly (keyof CandidateCost)[] = [
  "behaviourChanges",
  "unreachableLeft",
  "sitesEdited",
  "typeSize",
];

/** `a` is no worse on every count and better on one. Equal counts keep both. */
function dominates(better: CandidateCost, worse: CandidateCost): boolean {
  return (
    COUNTS.every((key) => better[key] <= worse[key]) &&
    COUNTS.some((key) => better[key] < worse[key])
  );
}

function compareKeys(first: readonly number[], second: readonly number[]): number {
  for (let index = 0; index < Math.min(first.length, second.length); index++) {
    const difference = at(first, index) - at(second, index);
    if (difference !== 0) return difference;
  }
  return first.length - second.length;
}

function rank(ranked: readonly Ranked[], suggestions: number): Candidate[] {
  const kept = ranked.filter(
    (entry) => !ranked.some((other) => dominates(other.candidate.cost, entry.candidate.cost)),
  );
  return [...kept]
    .sort(
      (left, right) =>
        COUNTS.reduce(
          (difference, key) => difference || left.candidate.cost[key] - right.candidate.cost[key],
          0,
        ) ||
        KIND_ORDER[left.candidate.kind] - KIND_ORDER[right.candidate.kind] ||
        compareKeys(left.declaration, right.declaration),
    )
    .slice(0, suggestions)
    .map((ranked) => ranked.candidate);
}
