/*
 * The table a finding of react/convention/combine-states-to-eliminate-invalid-state is worded
 * from: which code reaches each reached row, and the cases of a union
 * that keeps exactly the reached rows. Words are in combine-states-text.ts.
 */
import type { Certificate, CertificateMoment, StateTuple } from "@stateward/core";

/** The code that reaches a row: the initial values, and each run that makes it from another row. */
export type Reach = { initial: boolean; moments: CertificateMoment[] };

export const rowKey = (row: StateTuple): string => JSON.stringify(row);

/** Every row a write set makes from `row`: each written state takes each of its written classes. */
function successors(row: StateTuple, writes: ReadonlyMap<number, readonly string[]>): string[][] {
  let results: string[][] = [[...row]];
  for (const [slot, classes] of writes) {
    results = results.flatMap((base) =>
      classes.map((id) => base.map((value, index) => (index === slot ? id : value))),
    );
  }
  return results;
}

/** A moment's writes to the group, by slot; joined when it writes a state twice. */
function writesOf(
  moment: CertificateMoment,
  variables: readonly string[],
  domainOf: (variable: string) => readonly string[],
): Map<number, string[]> {
  const writes = new Map<number, string[]>();
  for (const write of moment.writes) {
    const slot = variables.indexOf(write.variable);
    if (slot < 0) continue;
    const classes = write.value.kind === "classes" ? write.value.classes : domainOf(write.variable);
    const known = writes.get(slot) ?? [];
    writes.set(slot, [...new Set([...known, ...classes])]);
  }
  return writes;
}

/**
 * For each reached row, what reaches it: the initial values when it is an initial row, and each
 * moment that turns another reached row into it.
 */
export function reachOf(
  certificate: Certificate,
  variables: readonly string[],
  rows: readonly StateTuple[],
): Map<string, Reach> {
  const domainOf = (variable: string): string[] =>
    certificate.variables
      .find((entry) => entry.id === variable)
      ?.classes.map((stateClass) => stateClass.id) ?? [];
  const reached = new Map<string, Reach>(
    rows.map((row) => [rowKey(row), { initial: false, moments: [] }]),
  );
  const empty = variables.map(() => "");
  for (const row of successors(empty, writesOf(certificate.initial, variables, domainOf))) {
    const reach = reached.get(rowKey(row));
    if (reach !== undefined) reach.initial = true;
  }
  for (const moment of certificate.moments) {
    const writes = writesOf(moment, variables, domainOf);
    if (writes.size === 0) continue;
    for (const row of rows) {
      for (const next of successors(row, writes)) {
        const key = rowKey(next);
        const reach = reached.get(key);
        if (key === rowKey(row) || reach === undefined || reach.moments.includes(moment)) continue;
        reach.moments.push(moment);
      }
    }
  }
  return reached;
}

/** A product of classes, one set per state: the rows it stands for are every combination. */
export type Cell = readonly (readonly string[])[];

/**
 * Merges cells that differ in one state only, while `may` allows it, until none do. A merged cell
 * stands for exactly the rows of the two, so the result covers the same rows.
 */
export function merged(
  cells: readonly Cell[],
  order: (slot: number) => readonly string[],
  may: (left: Cell, right: Cell, slot: number) => boolean = () => true,
): Cell[] {
  const result = [...cells];
  const same = (left: readonly string[], right: readonly string[]) =>
    left.length === right.length && left.every((id) => right.includes(id));
  for (;;) {
    let changed = false;
    for (let left = 0; left < result.length && !changed; left++) {
      for (let right = left + 1; right < result.length && !changed; right++) {
        const a = result[left];
        const b = result[right];
        if (a === undefined || b === undefined) continue;
        const differ = a.flatMap((classes, slot) => (same(classes, b[slot] ?? []) ? [] : [slot]));
        const [slot] = differ;
        if (differ.length !== 1 || slot === undefined || !may(a, b, slot)) continue;
        const union = new Set([...(a[slot] ?? []), ...(b[slot] ?? [])]);
        result[left] = a.map((classes, index) =>
          index === slot ? order(slot).filter((id) => union.has(id)) : classes,
        );
        result.splice(right, 1);
        changed = true;
      }
    }
    if (!changed) return result;
  }
}

/** One case of the union a hint shows: its label, and the classes of each state in it. */
export type UnionCase = { label: string; cell: Cell };

export type UnionShape = {
  /** A state of string literals that tells the cases apart itself, instead of `status`. */
  discriminant: number | undefined;
  cases: UnionCase[];
};

/**
 * The cases of a union that holds exactly `rows`: rows that differ only in what an unset
 * state holds, then rows that differ only in a boolean, are one case. A state of string literals
 * is the discriminant; otherwise a case is named by the states it holds, `idle` by none.
 */
export function unionOf(
  rows: readonly StateTuple[],
  info: {
    names: readonly string[];
    domain: (slot: number) => readonly string[];
    isUnset: (slot: number, id: string) => boolean;
    label: (name: string) => string;
  },
): UnionShape {
  const slots = info.names.map((_, slot) => slot);
  const isBoolean = (slot: number) => {
    const domain = info.domain(slot);
    return domain.length === 2 && domain.includes("true") && domain.includes("false");
  };
  const discriminant = slots.find((slot) =>
    info.domain(slot).every((id) => id.startsWith('"') && id.endsWith('"')),
  );
  const held = (cell: Cell, slot: number) => {
    const classes = cell[slot] ?? [];
    return (
      slot !== discriminant &&
      !classes.every((id) => info.isUnset(slot, id)) &&
      !(isBoolean(slot) && classes.length === 2)
    );
  };
  const heldKey = (cell: Cell) => slots.filter((slot) => held(cell, slot)).join(",");
  // With a discriminant, rows of one case merge whatever they hold: the discriminant names it.
  const byHeld = (left: Cell, right: Cell, slot: number) =>
    slot !== discriminant && (discriminant !== undefined || heldKey(left) === heldKey(right));
  // A boolean becomes a field of a case that holds something else; a flag alone names its case.
  const byBoolean = (left: Cell, _right: Cell, slot: number) =>
    slot !== discriminant &&
    isBoolean(slot) &&
    slots.some((other) => !isBoolean(other) && held(left, other));
  const cells = merged(
    merged(
      rows.map((row) => row.map((id) => [id])),
      info.domain,
      byHeld,
    ),
    info.domain,
    byBoolean,
  );
  const labels = new Set<string>();
  // How many cases hold each state: a case is named first by what sets it apart.
  const holders = slots.map((slot) => cells.filter((cell) => held(cell, slot)).length);
  const cases = cells.map((cell): UnionCase => {
    const at = discriminant === undefined ? undefined : cell[discriminant]?.[0];
    if (at !== undefined) return { label: at, cell };
    const on = slots.filter((slot) => held(cell, slot));
    // A flag that is true names the case first, then the other states it holds, the last first;
    // a state fewer cases hold comes before one more cases hold.
    const flags = on.filter((slot) => isBoolean(slot));
    const ordered = [...flags.reverse(), ...on.filter((slot) => !isBoolean(slot)).reverse()];
    const choices = ordered
      .map((slot, index) => ({ slot, index }))
      .sort(
        (left, right) =>
          (holders[left.slot] ?? 0) - (holders[right.slot] ?? 0) || left.index - right.index,
      )
      .map(({ slot }) => info.label(info.names[slot] ?? ""));
    const first = choices.find((choice) => !labels.has(choice));
    const base = choices[0] ?? "idle";
    const label = first ?? (labels.has(base) ? `${base}${String(labels.size + 1)}` : base);
    labels.add(label);
    return { label: `"${label}"`, cell };
  });
  // The case that holds nothing first, as it is usually the initial one.
  const idle = cases.findIndex((entry) => entry.label === '"idle"');
  const [first] = idle > 0 ? cases.splice(idle, 1) : [];
  return { discriminant, cases: first === undefined ? cases : [first, ...cases] };
}
