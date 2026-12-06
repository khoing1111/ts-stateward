/*
 * Checks a `StateModel` and turns it into indexed form, in a fixed order that does not depend on
 * the order of the caller's lists (SW5): variables by declaration place, moments, reads, open
 * variables and write sites by place, then id.
 */
import type { Location } from "../types.js";
import type {
  MomentEnd,
  MomentLabel,
  OpenVariable,
  StateClass,
  StateModel,
  StateWrite,
  WriteSite,
} from "./types.js";

/** Reads an index the code itself computed; a miss is a bug in this module, not in the input. */
export function at<T>(list: readonly T[], index: number): T {
  const value = list[index];
  if (value === undefined) throw new Error(`state model: index ${String(index)} out of range`);
  return value;
}

export function comparePlaces(first: Location, second: Location): number {
  if (first.file !== second.file) return first.file < second.file ? -1 : 1;
  return first.start - second.start || first.end - second.end;
}

export function compareText(first: string, second: string): number {
  if (first === second) return 0;
  return first < second ? -1 : 1;
}

export type IndexedVariable = {
  id: string;
  name: string;
  declaredAt: Location;
  classes: readonly StateClass[];
};

/** A moment's writes as (variable index, class indices), sorted by variable. */
export type IndexedWrites = readonly { variable: number; classes: readonly number[] }[];

export type IndexedMoment = {
  id: string;
  label: MomentLabel | "unknown";
  name: string;
  at: Location;
  endsBy: MomentEnd | "anytime";
  writes: IndexedWrites;
  /** The caller's writes, sorted, for the certificate. */
  sources: readonly StateWrite[];
};

export type IndexedRead = {
  variable: number;
  conditions: readonly { variable: number; classes: readonly number[] }[];
  at: Location;
};

export type IndexedModel = {
  scope: string;
  variables: readonly IndexedVariable[];
  initial: IndexedMoment;
  /** The caller's moments, then one unknown moment per open variable entry. */
  moments: readonly IndexedMoment[];
  reads: { kind: "given"; reads: readonly IndexedRead[] } | { kind: "not-given" };
  open: readonly OpenVariable[];
  writeSites: readonly WriteSite[];
};

export type Indexed = { kind: "ok"; model: IndexedModel } | { kind: "invalid"; problems: string[] };

function sortWrites(writes: readonly StateWrite[]): StateWrite[] {
  return [...writes].sort(
    (left, right) => compareText(left.variable, right.variable) || comparePlaces(left.at, right.at),
  );
}

/** Indexes the model, or lists every problem with it, sorted. */
export function indexModel(model: StateModel): Indexed {
  const problems: string[] = [];
  const variables = [...model.variables].sort(
    (left, right) =>
      comparePlaces(left.declaredAt, right.declaredAt) || compareText(left.id, right.id),
  );
  const position = new Map<string, number>();
  variables.forEach((variable, index) => {
    if (position.has(variable.id)) problems.push(`variable ${variable.id} is declared twice`);
    position.set(variable.id, index);
    if (variable.classes.length === 0) problems.push(`variable ${variable.id} has no class`);
    const ids = new Set(variable.classes.map((stateClass) => stateClass.id));
    if (ids.size !== variable.classes.length) {
      problems.push(`variable ${variable.id} lists a class twice`);
    }
  });

  const classIndex = (variable: number, id: string, where: string): number => {
    const index = at(variables, variable).classes.findIndex((stateClass) => stateClass.id === id);
    if (index < 0) problems.push(`${where}: ${at(variables, variable).id} has no class ${id}`);
    return index;
  };
  const variableIndex = (id: string, where: string): number | undefined => {
    const index = position.get(id);
    if (index === undefined) problems.push(`${where}: no variable ${id}`);
    return index;
  };

  const indexWrites = (writes: readonly StateWrite[], where: string): IndexedWrites => {
    const joined = new Map<number, Set<number>>();
    for (const write of writes) {
      const variable = variableIndex(write.variable, where);
      if (variable === undefined) continue;
      const classes = joined.get(variable) ?? new Set<number>();
      joined.set(variable, classes);
      switch (write.value.kind) {
        case "unknown":
          at(variables, variable).classes.forEach((_, index) => classes.add(index));
          break;
        case "classes":
          if (write.value.classes.length === 0) {
            problems.push(`${where}: the write of ${write.variable} stores no class`);
          }
          for (const id of write.value.classes) {
            const index = classIndex(variable, id, where);
            if (index >= 0) classes.add(index);
          }
          break;
      }
    }
    return [...joined.entries()]
      .sort(([left], [right]) => left - right)
      .map(([variable, classes]) => ({
        variable,
        classes: [...classes].sort((left, right) => left - right),
      }));
  };

  const initialWrites = indexWrites(model.initial.writes, `initial ${model.initial.id}`);
  variables.forEach((variable, index) => {
    if (!initialWrites.some((write) => write.variable === index)) {
      problems.push(`initial ${model.initial.id}: no initial value for ${variable.id}`);
    }
  });
  const initial: IndexedMoment = {
    id: model.initial.id,
    label: "unknown",
    name: "initial",
    at: model.initial.at,
    endsBy: "anytime",
    writes: initialWrites,
    sources: sortWrites(model.initial.writes),
  };

  const momentIds = new Set<string>([model.initial.id]);
  const given = [...model.moments]
    .sort((left, right) => comparePlaces(left.at, right.at) || compareText(left.id, right.id))
    .map((moment): IndexedMoment => {
      if (momentIds.has(moment.id)) problems.push(`moment ${moment.id} is listed twice`);
      momentIds.add(moment.id);
      return {
        id: moment.id,
        label: moment.label,
        name: moment.name,
        at: moment.at,
        endsBy: moment.endsBy,
        writes: indexWrites(moment.writes, `moment ${moment.id}`),
        sources: sortWrites(moment.writes),
      };
    });

  const open = [...model.open].sort(
    (left, right) =>
      compareText(left.variable, right.variable) ||
      comparePlaces(left.at, right.at) ||
      compareText(left.reason, right.reason),
  );
  const unknown = open.flatMap((entry): IndexedMoment[] => {
    const variable = variableIndex(entry.variable, `open ${entry.variable}`);
    if (variable === undefined) return [];
    const write: StateWrite = {
      variable: entry.variable,
      value: { kind: "unknown" },
      at: entry.at,
      trust: { kind: "typed" },
    };
    return [
      {
        id: unknownMomentId(entry),
        label: "unknown",
        name: entry.reason,
        at: entry.at,
        endsBy: "anytime",
        writes: [{ variable, classes: at(variables, variable).classes.map((_, index) => index) }],
        sources: [write],
      },
    ];
  });

  const reads: IndexedModel["reads"] =
    model.reads.kind === "not-given"
      ? { kind: "not-given" }
      : {
          kind: "given",
          reads: [...model.reads.reads]
            .sort(
              (left, right) =>
                comparePlaces(left.at, right.at) || compareText(left.variable, right.variable),
            )
            .flatMap((read): IndexedRead[] => {
              const where = `read of ${read.variable}`;
              const variable = variableIndex(read.variable, where);
              if (variable === undefined) return [];
              const conditions =
                read.guard.kind === "always"
                  ? []
                  : read.guard.conditions.flatMap((condition) => {
                      const conditionVariable = variableIndex(condition.variable, where);
                      if (conditionVariable === undefined) return [];
                      const classes = condition.classes
                        .map((id) => classIndex(conditionVariable, id, where))
                        .filter((index) => index >= 0)
                        .sort((left, right) => left - right);
                      return [{ variable: conditionVariable, classes }];
                    });
              return [{ variable, conditions, at: read.at }];
            }),
        };

  const writeSites = [...model.writeSites].sort(
    (left, right) => compareText(left.variable, right.variable) || comparePlaces(left.at, right.at),
  );
  const written = [initial, ...given].flatMap((moment) => moment.sources);
  const isWritten = (variable: string, at: Location) =>
    written.some((write) => write.variable === variable && comparePlaces(write.at, at) === 0);
  for (const site of writeSites) {
    variableIndex(site.variable, "write site");
    // A replaced write is covered by what replaces it, followed to a write of a moment.
    const seen: Location[] = [];
    let at: Location | undefined = site.at;
    while (at !== undefined && !isWritten(site.variable, at)) {
      const here: Location = at;
      if (seen.some((place) => comparePlaces(place, here) === 0)) at = undefined;
      else {
        seen.push(here);
        const next = writeSites.find(
          (other) => other.variable === site.variable && comparePlaces(other.at, here) === 0,
        )?.overriddenBy;
        at = next?.file === here.file && next.start > here.start ? next : undefined;
      }
    }
    if (at === undefined) {
      problems.push(
        `write site of ${site.variable} at ${site.at.file}:${String(site.at.start)} is in no moment`,
      );
    }
  }

  if (problems.length > 0) {
    return { kind: "invalid", problems: [...new Set(problems)].sort(compareText) };
  }
  return {
    kind: "ok",
    model: {
      scope: model.scope,
      variables,
      initial,
      moments: [...given, ...unknown],
      reads,
      open,
      writeSites,
    },
  };
}

/** The id of the unknown moment an open variable entry adds. */
export function unknownMomentId(entry: OpenVariable): string {
  return `unknown:${entry.variable}:${entry.reason}:${entry.at.file}:${String(entry.at.start)}`;
}

/**
 * The model without its constant variables: a variable no one else writes, whose initial value
 * and every write store the same one-value class. What it never changes from cannot be part of a
 * relation; its writes, reads and conditions are left out.
 */
export function withoutConstants(model: StateModel): StateModel {
  const open = new Set(model.open.map((entry) => entry.variable));
  const constant = new Set(
    model.variables.flatMap((variable) => {
      const holds = (id: string) =>
        variable.classes.find((stateClass) => stateClass.id === id)?.holds === "one-value";
      const first = model.initial.writes.find((write) => write.variable === variable.id);
      const [value, ...others] = first?.value.kind === "classes" ? first.value.classes : [];
      if (value === undefined || others.length > 0 || !holds(value) || open.has(variable.id)) {
        return [];
      }
      const same = model.moments.every((moment) =>
        moment.writes.every(
          (write) =>
            write.variable !== variable.id ||
            (write.value.kind === "classes" && write.value.classes.every((id) => id === value)),
        ),
      );
      return same ? [variable.id] : [];
    }),
  );
  if (constant.size === 0) return model;
  const kept = <T extends { variable: string }>(entries: readonly T[]): T[] =>
    entries.filter((entry) => !constant.has(entry.variable));
  return {
    ...model,
    variables: model.variables.filter((variable) => !constant.has(variable.id)),
    initial: { ...model.initial, writes: kept(model.initial.writes) },
    moments: model.moments.flatMap((moment) => {
      const writes = kept(moment.writes);
      return writes.length === 0 ? [] : [{ ...moment, writes }];
    }),
    reads:
      model.reads.kind === "not-given"
        ? model.reads
        : {
            kind: "given",
            reads: kept(model.reads.reads).map((read) =>
              read.guard.kind === "always"
                ? read
                : { ...read, guard: { kind: "when", conditions: kept(read.guard.conditions) } },
            ),
          },
    writeSites: kept(model.writeSites),
  };
}
