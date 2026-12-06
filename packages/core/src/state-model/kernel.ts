/*
 * The kernel: the trusted part of the state model. It re-checks a certificate with loops over its
 * own data and imports only types, so a bug in the analysis shows as a rejected certificate, never
 * as a false claim. The extraction from source stays trusted.
 */
import type { Location } from "../types.js";
import type {
  Candidate,
  CandidateInput,
  Certificate,
  CertificateMoment,
  KernelCheck,
  KernelFailure,
  KernelResult,
  StateTuple,
  StateVariable,
  StateWrite,
} from "./types.js";

type Fail = (check: KernelCheck, detail: string) => void;
/** A moment's writes: the classes each variable, by position, may take. */
type Writes = ReadonlyMap<number, ReadonlySet<string>>;

const key = (value: readonly unknown[]): string => JSON.stringify(value);
const place = (variable: string, at: Location): string =>
  key([variable, at.file, at.start, at.end]);
const sameSet = (first: readonly string[], second: readonly string[]): boolean => {
  const right = new Set(second);
  return new Set(first).size === right.size && first.every((item) => right.has(item));
};

/** The classes each variable is written; `unknown` is every class. Undefined for a foreign write. */
function writesOf(variables: readonly StateVariable[], writes: readonly StateWrite[]) {
  const result = new Map<number, Set<string>>();
  for (const write of writes) {
    const index = variables.findIndex((variable) => variable.id === write.variable);
    const all = variables[index]?.classes.map((stateClass) => stateClass.id) ?? [];
    const classes = write.value.kind === "unknown" ? all : write.value.classes;
    if (classes.length === 0 || !classes.every((id) => all.includes(id))) return undefined;
    result.set(index, new Set([...(result.get(index) ?? []), ...classes]));
  }
  return result;
}

/** Every tuple the writes produce from `tuple`. */
function steps(tuple: StateTuple, writes: Writes): StateTuple[] {
  let results: StateTuple[] = [tuple];
  for (const [index, classes] of writes) {
    results = results.flatMap((each) =>
      [...classes].map((id) => each.map((old, position) => (position === index ? id : old))),
    );
  }
  return results;
}

/** What every read shows in a tuple; a condition on a variable outside the group may hold. */
function looks(cert: Certificate, tuple: StateTuple): string {
  if (cert.reads.kind === "not-given") return "";
  const value = (id: string) => tuple[cert.variables.findIndex((variable) => variable.id === id)];
  return key(
    cert.reads.reads.map((read) => {
      const shown =
        read.guard.kind === "always" ||
        read.guard.conditions.every((condition) => {
          const held = value(condition.variable);
          return held === undefined || condition.classes.includes(held);
        });
      return shown ? (value(read.variable) ?? null) : null;
    }),
  );
}

/** Re-checks a certificate. Rejects with every failure found. */
export function checkCertificate(cert: Certificate): KernelResult {
  const failures: KernelFailure[] = [];
  const fail: Fail = (check, detail) => failures.push({ check, detail });
  const ids = cert.variables.map((variable) => variable.id);
  const table = new Set(cert.tuples.map(key));
  if (new Set(ids).size !== ids.length) fail("shape", "a variable is listed twice");
  if (table.size !== cert.tuples.length) fail("shape", "a tuple is listed twice");
  for (const tuple of cert.tuples) {
    const valid =
      tuple.length === ids.length &&
      tuple.every((id, index) => cert.variables[index]?.classes.some((c) => c.id === id));
    if (!valid) fail("shape", `tuple ${key(tuple)} does not match the variables`);
  }

  // Coverage: every listed write is in a moment; every open variable has its unknown moment.
  const all = [cert.initial, ...cert.moments];
  const written = new Set(all.flatMap((m) => m.writes.map((w) => place(w.variable, w.at))));
  const anytime = new Set(
    cert.moments
      .filter((moment) => moment.label === "unknown" && moment.writes.length === 1)
      .flatMap((moment) => moment.writes.filter((write) => write.value.kind === "unknown"))
      .map((write) => place(write.variable, write.at)),
  );
  // A replaced write is covered by what replaces it, followed to a write of a moment.
  const sites = new Map(cert.writeSites.map((site) => [place(site.variable, site.at), site]));
  const covered = (variable: string, from: Location): boolean => {
    const seen = new Set<string>();
    for (let at: Location | undefined = from; at !== undefined;) {
      const here = place(variable, at);
      if (written.has(here)) return true;
      if (seen.has(here)) return false;
      seen.add(here);
      // What replaces a write comes later in the same file. That it is in the same run is the
      // extraction's word: a write site does not say which run it belongs to.
      const next = sites.get(here)?.overriddenBy;
      at = next?.file === at.file && next.start > at.start ? next : undefined;
    }
    return false;
  };
  for (const site of cert.writeSites) {
    if (!covered(site.variable, site.at))
      fail("coverage", `the write of ${site.variable} at ${String(site.at.start)} is in no moment`);
  }
  for (const open of cert.open) {
    if (!anytime.has(place(open.variable, open.at)))
      fail("coverage", `open variable ${open.variable} has no unknown moment`);
  }
  const initial = writesOf(cert.variables, cert.initial.writes);
  if (initial?.size !== ids.length) {
    fail("coverage", "the initial moment does not write every variable");
    return { kind: "rejected", failures };
  }

  // The table is the least fixpoint, each contradicting moment replaced by its repair.
  const contradicting = cert.claim.set === "settled" ? cert.claim.contradicting : [];
  const used: Writes[] = [];
  for (const moment of cert.moments) {
    const writes = writesOf(cert.variables, moment.writes);
    if (writes === undefined) {
      fail("shape", `moment ${moment.id} writes a variable or class outside the group`);
      continue;
    }
    const repair = contradicting.find((entry) => entry.moment === moment.id)?.repair;
    if (repair !== undefined) checkRepair(cert, moment, writes, repair, fail);
    used.push(repair ? new Map(repair.map((id, index) => [index, new Set([id])])) : writes);
  }
  for (const { moment } of contradicting) {
    if (!cert.moments.some((listed) => listed.id === moment)) fail("repair", `no moment ${moment}`);
  }
  const start = steps(
    ids.map(() => ""),
    initial,
  );
  const reached = new Map(start.map((tuple) => [key(tuple), tuple]));
  const queue = [...reached.values()];
  // `for…of` also visits the tuples pushed while it runs: a breadth-first walk.
  for (const tuple of queue) {
    for (const next of used.flatMap((writes) => steps(tuple, writes))) {
      if (reached.has(key(next))) continue;
      reached.set(key(next), next);
      queue.push(next);
    }
  }
  if (!sameSet([...reached.keys()], [...table]))
    fail("fixpoint", "the table is not the set the moments reach from the initial tuples");

  checkClaim(cert, fail);
  if (cert.candidate.kind !== "none") {
    const candidateFailures = checkCandidateTable({
      variables: cert.variables,
      tuples: cert.tuples,
      initial: start,
      contradicting: contradicting.map((entry) => entry.moment),
      candidate: cert.candidate,
    });
    for (const detail of candidateFailures) fail("candidate", detail);
  }
  return failures.length === 0 ? { kind: "accepted" } : { kind: "rejected", failures };
}

/** The moment leaves the table, its repair is the one tuple that fits, and every read agrees. */
function checkRepair(
  cert: Certificate,
  moment: CertificateMoment,
  writes: Writes,
  repair: StateTuple,
  fail: Fail,
): void {
  const problem = (text: string) => {
    fail("repair", `moment ${moment.id}: ${text}`);
  };
  if (moment.label === "unknown") problem("not the scope's own write");
  const fits = (tuple: StateTuple) =>
    [...writes].every(([index, classes]) => classes.has(tuple[index] ?? ""));
  const fitting = cert.tuples.filter(fits);
  if (fitting.length !== 1 || key(fitting[0] ?? []) !== key(repair))
    problem("the repair is not the one tuple that fits");
  const holds = (id: string, index: number) =>
    cert.variables[index]?.classes.find((stateClass) => stateClass.id === id)?.holds;
  if (!repair.every((id, index) => writes.has(index) || holds(id, index) === "one-value"))
    problem("the repair sets a class that holds many values");
  const table = new Set(cert.tuples.map(key));
  const leaving = cert.tuples
    .flatMap((tuple) => steps(tuple, writes))
    .filter((t) => !table.has(key(t)));
  if (leaving.length === 0) problem("it never leaves the table");
  if (leaving.some((tuple) => looks(cert, tuple) !== looks(cert, repair)))
    problem("a read shows its result differently from the repair");
}

/** The relations, as loops over the table. */
function checkClaim(cert: Certificate, fail: Fail): void {
  const { relations } = cert.claim;
  const { tuples } = cert;
  const at = (id: string) => cert.variables.findIndex((variable) => variable.id === id);
  const known = (...names: string[]) => names.every((name) => at(name) >= 0);
  const claim = (ok: boolean, text: string) => {
    if (!ok) fail("claim", text);
  };
  let typed: StateTuple[] = [[]];
  for (const variable of cert.variables) {
    typed = typed.flatMap((tuple) => variable.classes.map((c) => [...tuple, c.id]));
  }
  const table = new Set(tuples.map(key));
  const outside = typed.map(key).filter((each) => !table.has(each));
  claim(sameSet(outside, relations.outside.map(key)), "the tuples outside the table differ");
  for (const { from, to, table: rows } of relations.dependencies) {
    const fixed = (tuple: StateTuple) =>
      rows.some((row) => row.from === tuple[at(from)] && row.to === tuple[at(to)]);
    claim(known(from, to) && tuples.every(fixed), `${from} does not fix ${to}`);
  }
  for (const { a, aRest, b, bRest } of relations.exclusions) {
    const restA = (tuple: StateTuple) => tuple[at(a)] === aRest;
    const restB = (tuple: StateTuple) => tuple[at(b)] === bRest;
    const ok =
      known(a, b) &&
      tuples.every((tuple) => restA(tuple) || restB(tuple)) &&
      !tuples.every(restA) &&
      !tuples.every(restB) &&
      tuples.some((tuple) => restA(tuple) && restB(tuple));
    claim(ok, `${a} and ${b} are not exclusive`);
  }
}

/** Whether a candidate's own fields name its table's variables (the message is built from them). */
function namesItsVariables(input: CandidateInput, candidate: Candidate): boolean {
  if (candidate.kind === "keep" || candidate.kind === "union") return true;
  const { variables, cases } = candidate.table;
  if (candidate.kind === "derive") {
    return (
      candidate.from !== candidate.variable &&
      sameSet(variables, [candidate.from, candidate.variable]) &&
      cases.every((each) => each.computed.some((c) => c.variable === candidate.variable))
    );
  }
  const flag = input.variables.find((variable) => variable.id === candidate.flag);
  return (
    candidate.flag !== candidate.data &&
    sameSet(variables, [candidate.flag, candidate.data]) &&
    flag?.classes.some((stateClass) => stateClass.id === candidate.nullWhen) === true
  );
}

/**
 * A nullable candidate's `nullWhen`: one case holds no data, it computes the flag as `nullWhen`,
 * and a tuple maps to it exactly when its flag is `nullWhen`.
 */
function nullWhenHolds(candidate: Extract<Candidate, { kind: "nullable" }>): boolean {
  const { table, flag, data, nullWhen } = candidate;
  const absent = table.cases.filter((each) => !each.fields.some((f) => f.variable === data));
  const [none] = absent;
  const slot = table.variables.indexOf(flag);
  return (
    absent.length === 1 &&
    none?.computed.some((c) => c.variable === flag && c.class === nullWhen) === true &&
    table.encoding.every((entry) => (entry.tuple[slot] === nullWhen) === (entry.case === none.name))
  );
}

/**
 * One candidate's table: the changed moments are the contradicting writes; its fields name its
 * variables; the map from the table to its cases is one-to-one; each case reads every old variable
 * back, computing only classes of one value; the initial tuples map to its initial cases.
 */
export function checkCandidateTable(input: CandidateInput): string[] {
  const { candidate } = input;
  const failures: string[] = [];
  const changed = candidate.changes.map((entry) => entry.moment);
  if (!sameSet(changed, input.contradicting))
    failures.push("the changed moments are not the contradicting writes");
  if (!namesItsVariables(input, candidate))
    failures.push(`the ${candidate.kind} candidate's fields do not name its variables`);
  if (candidate.kind === "keep") return failures;
  const { table } = candidate;
  const slots = table.variables.map((id) => input.variables.findIndex((v) => v.id === id));
  if (slots.length === 0 || slots.some((slot) => slot < 0) || new Set(slots).size !== slots.length)
    return [...failures, "the candidate's variables are not variables of the table"];

  const project = (tuple: StateTuple): StateTuple => slots.map((slot) => tuple[slot] ?? "");
  const projected = [...new Map(input.tuples.map((t) => [key(project(t)), project(t)])).values()];
  const encoded = new Map(table.encoding.map((entry) => [key(entry.tuple), entry.case]));
  if (encoded.size !== table.encoding.length || !sameSet([...encoded.keys()], projected.map(key)))
    failures.push("the encoding does not list each tuple once");
  if (candidate.kind === "nullable" && !nullWhenHolds(candidate))
    failures.push(`the flag is not ${candidate.nullWhen} exactly in the case without the data`);
  for (const tuple of projected) {
    const found = table.cases.find((each) => each.name === encoded.get(key(tuple)));
    if (found === undefined) {
      failures.push(`tuple ${key(tuple)} has no case`);
      continue;
    }
    table.variables.forEach((id, index) => {
      const value = tuple[index] ?? "";
      const field = found.fields.find((each) => each.variable === id);
      const computed = found.computed.find((each) => each.variable === id);
      const holds = input.variables[slots[index] ?? -1]?.classes.find((c) => c.id === value)?.holds;
      // Read back from the case alone, each tuple is itself: the map is one-to-one.
      const readBack =
        (field === undefined) !== (computed === undefined) &&
        (field?.classes.includes(value) ?? (computed?.class === value && holds === "one-value"));
      if (!readBack) failures.push(`case ${found.name} does not read ${id} back as ${value}`);
    });
  }
  const initialCases = input.initial.map((tuple) => encoded.get(key(project(tuple))) ?? "");
  if (!sameSet(initialCases, table.initial)) failures.push("the initial cases differ");
  return failures;
}
