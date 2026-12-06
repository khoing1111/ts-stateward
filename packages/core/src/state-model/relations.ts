/*
 * Which set a group's relations are read on (R8), and the relations themselves
 * (R1 to R6). Every function reads a group's table and nothing else.
 */
import { at, type IndexedModel, type IndexedMoment } from "./normalize.js";
import { decode, reachableCodes, successors, type Group, type SlotWrites } from "./reachable.js";
import type { Location } from "../types.js";

export type GroupMoment = { moment: IndexedMoment; writes: SlotWrites };

export type GroupContext = {
  model: IndexedModel;
  group: Group;
  /** The moments that write a variable of the group, in model order. */
  moments: readonly GroupMoment[];
  start: readonly number[];
};

export type Contradiction = {
  moment: IndexedMoment;
  from: number;
  to: number;
  repair: number;
  looks: "same" | "reads-not-given";
};

export type BasisCodes =
  | {
      set: "reachable";
      why:
        | { kind: "no-contradicting-write" }
        | { kind: "no-repair"; moment: string }
        | { kind: "repair-shows-differently"; moment: string; read: Location };
    }
  | { set: "settled"; codes: readonly number[]; contradicting: readonly Contradiction[] };

function isTotal(context: GroupContext, writes: SlotWrites): boolean {
  return writes.length === context.group.members.length;
}

/** What a group's reads show in a tuple: per read, the class shown or -1 when hidden. */
function observe(context: GroupContext, code: number): { at: Location; shown: number }[] {
  const { model, group } = context;
  if (model.reads.kind === "not-given") return [];
  const tuple = decode(group, code);
  return model.reads.reads.flatMap((read) => {
    const slot = group.members.indexOf(read.variable);
    if (slot < 0) return [];
    // A condition on a variable outside the group may hold: treating it as true can only make
    // two tuples look different, never the same.
    const shown = read.conditions.every((condition) => {
      const conditionSlot = group.members.indexOf(condition.variable);
      return conditionSlot < 0 || condition.classes.includes(at(tuple, conditionSlot));
    });
    return [{ at: read.at, shown: shown ? at(tuple, slot) : -1 }];
  });
}

/** The first read that shows something different in `a` and `b`, if any. */
function differingRead(context: GroupContext, first: number, second: number): Location | undefined {
  const left = observe(context, first);
  const right = observe(context, second);
  return left.find((read, index) => read.shown !== at(right, index).shown)?.at;
}

/**
 * The settled set (D12): the reachable set of the group with each contradicting write replaced by
 * its repair. A contradicting write is a moment that writes part of the group and leaves the
 * tuples of the initial and total moments; its repair is the one such tuple that fits what it
 * writes, with one-value classes for what it does not write, and a write (not only the initial
 * values) must make it, unless the classes it gives what the write leaves are empty. The set is used only when every
 * contradicting write has a repair that the reads show the same way.
 */
export function basisOf(context: GroupContext): BasisCodes {
  const { group, moments, start } = context;
  const totals = moments.filter((groupMoment) => isTotal(context, groupMoment.writes));
  const base = new Set<number>(start);
  // What a write makes, apart from the initial values: a repair must be one of these.
  const made = new Set<number>();
  for (const total of totals) for (const code of successors(group, 0, total.writes)) made.add(code);
  for (const code of made) base.add(code);
  const settledBase = [...base].sort((left, right) => left - right);

  const contradicting: Contradiction[] = [];
  const repaired: SlotWrites[] = [];
  for (const entry of moments) {
    const steps = isTotal(context, entry.writes)
      ? []
      : settledBase.flatMap((from) =>
          successors(group, from, entry.writes)
            .filter((to) => !base.has(to))
            .map((to) => ({ from, to })),
        );
    const [first] = steps;
    if (first === undefined) {
      repaired.push(entry.writes);
      continue;
    }
    const written = new Set(entry.writes.map((write) => write.slot));
    const fits = settledBase.filter((code) => {
      const tuple = decode(group, code);
      return entry.writes.every((write) => write.classes.includes(at(tuple, write.slot)));
    });
    const [repair, ...others] = fits;
    const oneValue =
      repair !== undefined &&
      decode(group, repair).every(
        (value, slot) =>
          written.has(slot) ||
          at(at(context.model.variables, at(group.members, slot)).classes, value).holds ===
            "one-value",
      );
    // Someone else's write (an open variable's unknown moment) cannot be repaired here.
    const ours = entry.moment.label !== "unknown";
    // A combination only the initial values hold is a default, not one the code keeps, unless
    // what the repair restores is empty: a default of nothing yet (`null`, `""`, `false`).
    const restoresNothing =
      repair !== undefined &&
      decode(group, repair).every(
        (value, slot) =>
          written.has(slot) ||
          at(at(context.model.variables, at(group.members, slot)).classes, value).empty === true,
      );
    const kept = repair !== undefined && (made.has(repair) || restoresNothing);
    if (repair === undefined || others.length > 0 || !oneValue || !ours || !kept) {
      return { set: "reachable", why: { kind: "no-repair", moment: entry.moment.id } };
    }
    for (const step of steps) {
      const read = differingRead(context, step.to, repair);
      if (read !== undefined) {
        return {
          set: "reachable",
          why: { kind: "repair-shows-differently", moment: entry.moment.id, read },
        };
      }
    }
    contradicting.push({
      moment: entry.moment,
      from: first.from,
      to: first.to,
      repair,
      looks: context.model.reads.kind === "given" ? "same" : "reads-not-given",
    });
    repaired.push(decode(group, repair).map((value, slot) => ({ slot, classes: [value] })));
  }
  if (contradicting.length === 0) {
    return { set: "reachable", why: { kind: "no-contradicting-write" } };
  }
  return { set: "settled", codes: reachableCodes(group, start, repaired), contradicting };
}

export type IndexedRelations = {
  outside: readonly number[];
  constants: readonly { slot: number; value: number }[];
  dependencies: readonly {
    from: number;
    to: number;
    table: readonly (readonly [number, number])[];
  }[];
  exclusions: readonly { a: number; aRest: number; b: number; bRest: number }[];
  independent: readonly { a: number; b: number }[];
};

/** R1 to R6 on a set of tuples of one group. */
export function relationsOf(group: Group, codes: readonly number[]): IndexedRelations {
  const inSet = new Set(codes);
  const tuples = codes.map((code) => decode(group, code));
  const slots = group.members.map((_, slot) => slot);
  const valuesOf = (slot: number): number[] =>
    [...new Set(tuples.map((tuple) => at(tuple, slot)))].sort((left, right) => left - right);

  const outside: number[] = [];
  for (let code = 0; code < group.size; code++) if (!inSet.has(code)) outside.push(code);

  const constants = slots.flatMap((slot) => {
    const values = valuesOf(slot);
    const [value] = values;
    return values.length === 1 && value !== undefined ? [{ slot, value }] : [];
  });
  const constant = new Set(constants.map((entry) => entry.slot));

  const dependencies = slots.flatMap((from) =>
    slots.flatMap((to) => {
      if (from === to || constant.has(to)) return [];
      const table = new Map<number, number>();
      for (const tuple of tuples) {
        const known = table.get(at(tuple, from));
        if (known !== undefined && known !== at(tuple, to)) return [];
        table.set(at(tuple, from), at(tuple, to));
      }
      return [{ from, to, table: [...table.entries()].sort(([left], [right]) => left - right) }];
    }),
  );

  const exclusions = slots.flatMap((left) =>
    slots
      .filter((right) => right > left)
      .flatMap((right) =>
        valuesOf(left).flatMap((aRest) =>
          valuesOf(right).flatMap((bRest) => {
            const holds =
              tuples.every((tuple) => at(tuple, left) === aRest || at(tuple, right) === bRest) &&
              tuples.some((tuple) => at(tuple, left) !== aRest) &&
              tuples.some((tuple) => at(tuple, right) !== bRest) &&
              tuples.some((tuple) => at(tuple, left) === aRest && at(tuple, right) === bRest);
            return holds ? [{ a: left, aRest, b: right, bRest }] : [];
          }),
        ),
      ),
  );

  const independent = slots.flatMap((left) =>
    slots
      .filter((right) => right > left && !constant.has(left) && !constant.has(right))
      .flatMap((right) => {
        const pairs = new Set(
          tuples.map((tuple) => `${String(at(tuple, left))},${String(at(tuple, right))}`),
        );
        return pairs.size === valuesOf(left).length * valuesOf(right).length
          ? [{ a: left, b: right }]
          : [];
      }),
  );

  return { outside, constants, dependencies, exclusions, independent };
}
