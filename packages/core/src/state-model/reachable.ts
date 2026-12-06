/*
 * Groups and the reachable set (D9, R5). Variables written in a common moment form one group
 * (union-find); groups are independent, so each gets its own least fixpoint from the initial
 * moment. A tuple of a group is coded as one number, the first variable most significant, so
 * sorted codes are tuples in lexicographic order.
 */
import { at, type IndexedModel, type IndexedMoment, type IndexedWrites } from "./normalize.js";

/** Variables written together, by the moments' writes, in declaration order; sorted by first. */
export function groupsOf(model: IndexedModel): number[][] {
  const parent = model.variables.map((_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (at(parent, root) !== root) root = at(parent, root);
    // Path compression keeps later finds short.
    while (at(parent, index) !== root) {
      const next = at(parent, index);
      parent[index] = root;
      index = next;
    }
    return root;
  };
  for (const moment of model.moments) {
    const [first, ...rest] = moment.writes;
    if (first === undefined) continue;
    for (const write of rest) {
      const firstRoot = find(first.variable);
      const otherRoot = find(write.variable);
      if (firstRoot !== otherRoot)
        parent[Math.max(firstRoot, otherRoot)] = Math.min(firstRoot, otherRoot);
    }
  }
  const groups = new Map<number, number[]>();
  model.variables.forEach((_, index) => {
    const root = find(index);
    const members = groups.get(root) ?? [];
    members.push(index);
    groups.set(root, members);
  });
  return [...groups.values()].sort((left, right) => at(left, 0) - at(right, 0));
}

/** One group's coding: `members` are variable indices; `dims` their class counts. */
export type Group = {
  members: readonly number[];
  dims: readonly number[];
  strides: readonly number[];
  size: number;
};

export function makeGroup(model: IndexedModel, members: readonly number[]): Group {
  const dims = members.map((member) => at(model.variables, member).classes.length);
  const strides: number[] = [];
  let size = 1;
  for (let index = dims.length - 1; index >= 0; index--) {
    strides.unshift(size);
    size *= at(dims, index);
  }
  return { members, dims, strides, size };
}

export function decode(group: Group, code: number): number[] {
  return group.dims.map((dim, slot) => Math.floor(code / at(group.strides, slot)) % dim);
}

export function encode(group: Group, tuple: readonly number[]): number {
  return tuple.reduce((code, value, slot) => code + value * at(group.strides, slot), 0);
}

/** A moment's writes restricted to a group: (slot in the group, class indices). */
export type SlotWrites = readonly { slot: number; classes: readonly number[] }[];

export function slotWrites(group: Group, writes: IndexedWrites): SlotWrites {
  return writes.flatMap((write) => {
    const slot = group.members.indexOf(write.variable);
    return slot < 0 ? [] : [{ slot, classes: write.classes }];
  });
}

/** Every tuple a write set can produce from `code` (D8), in increasing order. */
export function successors(group: Group, code: number, writes: SlotWrites): number[] {
  let results = [code];
  for (const write of writes) {
    const stride = at(group.strides, write.slot);
    const current = Math.floor(code / stride) % at(group.dims, write.slot);
    results = results.flatMap((base) =>
      write.classes.map((value) => base + (value - current) * stride),
    );
  }
  return [...new Set(results)].sort((left, right) => left - right);
}

/** The tuples of the initial moment: the product of its classes for each variable. */
export function initialCodes(group: Group, initial: IndexedMoment): number[] {
  const writes = slotWrites(group, initial.writes);
  let codes = [0];
  for (const write of writes) {
    const stride = at(group.strides, write.slot);
    codes = codes.flatMap((base) => write.classes.map((value) => base + value * stride));
  }
  return [...new Set(codes)].sort((left, right) => left - right);
}

/** The least set containing `start` and closed under every write set (D9), sorted. */
export function reachableCodes(
  group: Group,
  start: readonly number[],
  moments: readonly SlotWrites[],
): number[] {
  const seen = new Set<number>(start);
  const queue = [...start];
  // `for…of` also visits the codes pushed while it runs: a breadth-first walk without `shift()`.
  for (const next of queue) {
    for (const writes of moments) {
      for (const code of successors(group, next, writes)) {
        if (seen.has(code)) continue;
        seen.add(code);
        queue.push(code);
      }
    }
  }
  return [...seen].sort((left, right) => left - right);
}
