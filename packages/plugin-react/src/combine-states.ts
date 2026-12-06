import ts from "@stateward/core/typescript";
import {
  analyzeStateModel,
  buildCertificate,
  checkCertificate,
  checkedRulesAt,
  defineRule,
  option,
} from "@stateward/core";
import type {
  Candidate,
  Certificate,
  CertificateMoment,
  CheckedGroup,
  Fix,
  StateModel,
  StateTuple,
  StateWrite,
  TypeQueries,
} from "@stateward/core";
import { isRead, setterCall } from "./effects.js";
import {
  componentsIn,
  declaringStatement,
  extractComponent,
  type ComponentState,
  type ExtractedComponent,
} from "./state-model.js";
import { waysHint, type Way } from "./text.js";
import { merged, reachOf, rowKey, unionOf, type Reach } from "./combine-states-table.js";
import {
  bareName,
  classWords,
  count,
  describe,
  EXPLAIN,
  GAP_FORMS,
  isLiteral,
  isWords,
  LIMIT_HINT,
  nameList,
  neverWords,
  RULE_ID,
  rowWords,
  shortList,
  unknownHint,
  unknownMessage,
  valueWords,
  type ValueWords,
} from "./combine-states-text.js";

function lineOf(sourceFile: ts.SourceFile, offset: number): number {
  return sourceFile.getLineAndCharacterOfPosition(offset).line + 1;
}

// ---- the finding -------------------------------------------------------------------------------

type GroupView = {
  extracted: ExtractedComponent;
  group: CheckedGroup;
  certificate: Certificate;
  nameOf: (variable: string) => string;
  stateOf: (variable: string) => ComponentState | undefined;
};

type Note = { node: ts.Node; message: string };

/** Whether a class of a variable reads as unset: a falsy value, or an empty array. */
function isUnset(view: GroupView, variable: string, id: string): boolean {
  return id === "[]" || (view.stateOf(variable)?.falsy.has(id) ?? false);
}

/** A state's classes, in its type's order. */
function domainOf(view: GroupView, variable: string): string[] {
  return view.stateOf(variable)?.classes.map((stateClass) => stateClass.id) ?? [];
}

/** The rows the relations and the candidates were read on: the reached or the settled rows. */
function basisRows(group: CheckedGroup): readonly StateTuple[] {
  return group.basis.set === "settled" ? group.basis.tuples : group.reachable;
}

/** The classes each variable takes in `rows`, in its type's order. */
function takenIn(view: GroupView, rows: readonly StateTuple[]): Map<string, string[]> {
  const taken = new Map<string, string[]>();
  view.group.variables.forEach((variable, index) => {
    const seen = new Set(rows.map((tuple) => tuple[index] ?? ""));
    taken.set(
      variable,
      domainOf(view, variable).filter((id) => seen.has(id)),
    );
  });
  return taken;
}

/** The words for some classes of a variable, the same in the headline, the notes and the hint. */
function wordsOf(view: GroupView, variable: string, classes: readonly string[]): ValueWords {
  return valueWords(view.nameOf(variable), classes, domainOf(view, variable));
}

/** The variables in the group's order (the order they are declared in). */
function inGroupOrder(view: GroupView, variables: readonly string[]): string[] {
  const order = (variable: string) => view.group.variables.indexOf(variable);
  return [...variables].sort((left, right) => order(left) - order(right));
}

/** The rows restricted to some variables, each once, in the order they first appear. */
function projected(
  view: GroupView,
  rows: readonly StateTuple[],
  variables: readonly string[],
): StateTuple[] {
  const slots = variables.map((variable) => view.group.variables.indexOf(variable));
  const found = new Map<string, StateTuple>();
  for (const row of rows) {
    const part = slots.map((slot) => row[slot] ?? "");
    found.set(rowKey(part), part);
  }
  return [...found.values()];
}

/**
 * The first contradicting write: a state it sets, with the class it sets, and a state it keeps
 * whose class differs from the repair's, with the class the repair gives it and the setter call.
 */
function contradictionOf(view: GroupView):
  | {
      written: { variable: string; to: string };
      kept: { variable: string; repair: string };
      call: ts.CallExpression | undefined;
      at: number;
    }
  | undefined {
  const { group, extracted } = view;
  if (group.basis.set !== "settled") return undefined;
  const [first] = group.basis.contradicting;
  const moment = extracted.model.moments.find((entry) => entry.id === first?.moment);
  if (first === undefined || moment === undefined) return undefined;
  const slots = group.variables.map((variable, index) => ({
    variable,
    to: first.to[index] ?? "",
    repair: first.repair[index] ?? "",
    write: moment.writes.find((write) => write.variable === variable),
  }));
  const written = slots.find((slot) => slot.write !== undefined);
  const kept = slots.find((slot) => slot.write === undefined && slot.to !== slot.repair);
  if (written?.write === undefined || kept === undefined) return undefined;
  const call = extracted.setterCalls.get(written.write.at.start);
  return {
    written,
    kept,
    call,
    at: call?.getStart() ?? first.at.start,
  };
}

/** The states a finding names, in declaration order: the hint changes these and no others. */
function namedOf(view: GroupView, top: Candidate): string[] {
  const settled = contradictionOf(view);
  if (settled !== undefined) return [settled.written.variable, settled.kept.variable];
  switch (top.kind) {
    case "derive":
      return inGroupOrder(view, [top.from, top.variable]);
    case "nullable":
      return inGroupOrder(view, [top.flag, top.data]);
    case "union":
      return inGroupOrder(view, top.table.variables);
    case "keep":
      return [...view.group.variables];
  }
}

/**
 * The state the finding points at, as it always did, so the findings stay where they were: the
 * computed state, the nullable data, else the first state of an exclusion.
 */
function anchorOf(view: GroupView, top: Candidate): string | undefined {
  const settled = contradictionOf(view);
  if (settled !== undefined) return settled.written.variable;
  if (top.kind === "derive") return top.variable;
  if (top.kind === "nullable") return top.data;
  const { exclusions } = view.group.relations;
  const unionVariables = top.kind === "union" ? top.table.variables : view.group.variables;
  const allUnset =
    exclusions.length > 0 &&
    exclusions.every(
      (exclusion) =>
        isUnset(view, exclusion.a, exclusion.aRest) && isUnset(view, exclusion.b, exclusion.bRest),
    );
  if (allUnset) return unionVariables[0];
  const [exclusion] = exclusions;
  if (exclusion !== undefined && unionVariables.length === 2) return exclusion.a;
  return view.group.variables[0];
}

/** What a setter call stores, in words: a literal, or the argument as written when it is short. */
function storedWords(view: GroupView, variable: string, id: string, call: ts.Node | undefined) {
  if (isLiteral(id)) return classWords(id);
  const argument =
    call !== undefined && ts.isCallExpression(call) ? call.arguments[0]?.getText() : undefined;
  if (argument !== undefined && !/[\n`]/.test(argument) && argument.length <= 30) {
    return `\`${argument}\``;
  }
  return wordsOf(view, variable, [id]).text;
}

/** The headline: the rows no write reaches, as a fact about the writes. */
function headlineOf(view: GroupView, named: readonly string[]): string {
  const { nameOf } = view;
  const settled = contradictionOf(view);
  if (settled !== undefined) {
    const { written, kept, call } = settled;
    const line = lineOf(view.extracted.component.getSourceFile(), settled.at);
    const to = storedWords(view, written.variable, written.to, call);
    const repair = isLiteral(kept.repair) ? ` to ${classWords(kept.repair)}` : "";
    return `line ${String(line)} sets \`${nameOf(written.variable)}\` to ${to} and keeps \`${nameOf(kept.variable)}\`; every other write that sets \`${nameOf(written.variable)}\` to ${to} also sets \`${nameOf(kept.variable)}\`${repair}`;
  }
  // One state computed from the other, whichever suggestion comes first: the strongest fact.
  const derived = view.group.suggestions.find(
    (candidate): candidate is Extract<Candidate, { kind: "derive" }> =>
      candidate.kind === "derive" &&
      named.length === 2 &&
      named.includes(candidate.from) &&
      named.includes(candidate.variable),
  );
  if (derived !== undefined) {
    const assignment = derivedAssignment(view, derived, takenIn(view, basisRows(view.group)));
    if (assignment !== undefined) {
      return `\`${assignment.target}\` always equals \`${assignment.expression}\``;
    }
  }
  const [first, second] = named;
  if (named.length === 2 && first !== undefined && second !== undefined) {
    const pair = pairHeadline(view, first, second);
    if (pair !== undefined) return pair;
  }
  if (named.length > 2 && atMostOne(view, named)) {
    return `at most one of ${nameList(named.map(nameOf))} is set at a time`;
  }
  const rows = projected(view, basisRows(view.group), named);
  const total = named.reduce((product, variable) => product * domainOf(view, variable).length, 1);
  return `${nameList(named.map(nameOf))} take only ${String(rows.length)} of their ${String(total)} combinations`;
}

/**
 * The one-row form for two states: `A` is never <a> while `B` is <b>, when the rows never reached
 * share the subject's class. The subject is the state whose class there is a literal, a set one
 * first; else the first declared.
 */
function pairHeadline(view: GroupView, a: string, b: string): string | undefined {
  const taken = takenIn(view, view.group.reachable);
  const seen = new Set(projected(view, basisRows(view.group), [a, b]).map(rowKey));
  const never = (taken.get(a) ?? []).flatMap((left) =>
    (taken.get(b) ?? [])
      .filter((right) => !seen.has(rowKey([left, right])))
      .map((right) => [left, right] as const),
  );
  const firsts = [...new Set(never.map(([left]) => left))];
  const seconds = [...new Set(never.map(([, right]) => right))];
  const options: { subject: string; is: string; other: string; classes: string[] }[] = [];
  const [onlyFirst] = firsts;
  const [onlySecond] = seconds;
  if (firsts.length === 1 && onlyFirst !== undefined) {
    options.push({ subject: a, is: onlyFirst, other: b, classes: seconds });
  }
  if (seconds.length === 1 && onlySecond !== undefined) {
    options.push({ subject: b, is: onlySecond, other: a, classes: firsts });
  }
  const rank = (option: (typeof options)[number]) =>
    !isLiteral(option.is) ? 2 : isUnset(view, option.subject, option.is) ? 1 : 0;
  const [best] = [...options].sort((left, right) => rank(left) - rank(right));
  if (best === undefined) return undefined;
  return `${neverWords(view.nameOf(best.subject), wordsOf(view, best.subject, [best.is]))} while ${isWords(view.nameOf(best.other), wordsOf(view, best.other, best.classes))}`;
}

/** Whether every two of the states are exclusive around their unset values. */
function atMostOne(view: GroupView, named: readonly string[]): boolean {
  const { exclusions } = view.group.relations;
  return named.every((left, index) =>
    named
      .slice(index + 1)
      .every((right) =>
        exclusions.some(
          (exclusion) =>
            ((exclusion.a === left && exclusion.b === right) ||
              (exclusion.a === right && exclusion.b === left)) &&
            isUnset(view, exclusion.a, exclusion.aRest) &&
            isUnset(view, exclusion.b, exclusion.bRest),
        ),
      ),
  );
}

/** The type of a field of a union case: the types its classes stand for. */
function fieldType(state: ComponentState | undefined, classes: readonly string[]): string {
  if (state === undefined) return "unknown";
  const [only] = classes;
  if (classes.length === 1 && (only === "true" || only === "false")) return only;
  const parts: string[] = [];
  const add = (part: string) => {
    if (!parts.includes(part)) parts.push(part);
  };
  // Literal cases (`"admin"`, `3`) are written as they are, a flag as `boolean`, and `null` and
  // `undefined` last, as people write them.
  const last = ["true", "false", "null", "undefined"];
  for (const id of classes) {
    if (!last.includes(id)) add(state.typeTexts.get(id) ?? id);
  }
  if (classes.some((id) => id === "true" || id === "false")) add("boolean");
  for (const id of ["null", "undefined"]) if (classes.includes(id)) add(id);
  return parts
    .map((part) => (parts.length > 1 && part.includes("=>") ? `(${part})` : part))
    .join(" | ");
}

const MAX_CASES = 6;

/**
 * The union that keeps every row the states reach, one case per line up to 6, then what it
 * keeps and what it changes, as a comment.
 */
function unionExample(view: GroupView, named: readonly string[], anchor: ts.Node): string[] {
  const { nameOf } = view;
  // The rows in the order the notes list them, so the cases read in the same order.
  const basis = new Set(basisRows(view.group).map(rowKey));
  const ordered = reachedRows(view, anchor)
    .map((entry) => entry.row)
    .filter((row) => basis.has(rowKey(row)));
  const rows = projected(view, ordered, named);
  const shape = unionOf(rows, {
    names: named.map(nameOf),
    domain: (slot) => domainOf(view, named[slot] ?? ""),
    isUnset: (slot, id) => isUnset(view, named[slot] ?? "", id),
    label: bareName,
  });
  const { discriminant } = shape;
  const [first] = named;
  const base = first === undefined ? "state" : bareName(nameOf(first));
  const typeName = `${base.charAt(0).toUpperCase()}${base.slice(1)}State`;
  const lines = shape.cases.slice(0, MAX_CASES).map((entry) => {
    const fields = named.flatMap((variable, slot) => {
      const classes = entry.cell[slot] ?? [];
      if (slot === discriminant || classes.every((id) => isUnset(view, variable, id))) return [];
      if (discriminant === undefined && classes.length === 1 && classes[0] === "true") return [];
      return [`${nameOf(variable)}: ${fieldType(view.stateOf(variable), classes)}`];
    });
    const head =
      discriminant === undefined
        ? `status: ${entry.label}`
        : `${nameOf(named[discriminant] ?? "")}: ${entry.label}`;
    return `  | { ${[head, ...fields].join("; ")} }`;
  });
  const more = shape.cases.length - MAX_CASES;
  const model = view.extracted.model;
  const sites = model.writeSites.filter((site) => named.includes(site.variable)).length;
  const reads =
    model.reads.kind === "given"
      ? model.reads.reads.filter((read) => named.includes(read.variable)).length
      : 0;
  // The row a contradicting write makes is gone once the hint changes it: not "all" of them.
  const reached = projected(view, view.group.reachable, named).length;
  const kept =
    rows.length < reached
      ? `keeps ${String(rows.length)} of the ${count(reached, "combination")} the code reaches`
      : `keeps the ${count(rows.length, "combination")} the code reaches`;
  return [
    `type ${typeName} =`,
    ...lines,
    ...(more > 0 ? [`  // and ${count(more, "more case")}`] : []),
    `// ${kept}; changes ${count(sites, "setter call")} and ${count(reads, "read")}`,
  ];
}

function waysOf(
  view: GroupView,
  candidates: readonly Candidate[],
  named: readonly string[],
  anchor: ts.Node,
): Way[] {
  const { nameOf } = view;
  const taken = takenIn(view, basisRows(view.group));
  // The ways change the states the headline names, and no others.
  const same = (variables: readonly string[]) =>
    variables.length === named.length && variables.every((variable) => named.includes(variable));
  const union = (): Way => ({
    text: "combine them into one state",
    example: unionExample(view, named, anchor),
  });
  const ways: Way[] = [];
  for (const candidate of candidates) {
    switch (candidate.kind) {
      case "derive": {
        if (!same([candidate.from, candidate.variable])) break;
        const assignment = derivedAssignment(view, candidate, taken);
        ways.push({
          text:
            assignment === undefined
              ? `combine them: keep \`${nameOf(candidate.from)}\` and compute \`${nameOf(candidate.variable)}\` from it`
              : `combine them: keep \`${nameOf(candidate.from)}\` and compute \`const ${assignment.target} = ${assignment.expression}\``,
        });
        break;
      }
      case "nullable": {
        if (!same([candidate.flag, candidate.data])) break;
        // A flag whose data is already `null` at rest is the derive case, said once.
        const derived = candidates.some(
          (other) =>
            other.kind === "derive" &&
            other.variable === candidate.flag &&
            other.from === candidate.data,
        );
        if (derived) break;
        const object = candidate.table.cases.find((entry) => entry.name === "object");
        const classes = object?.fields[0]?.classes ?? [];
        // Data that can already be `null` while the flag is on: one state with named cases.
        if (classes.some((id) => id === "null" || id === "undefined")) {
          ways.push(union());
          break;
        }
        const flag = nameOf(candidate.flag);
        const data = nameOf(candidate.data);
        const type = fieldType(view.stateOf(candidate.data), classes);
        const flagClasses = domainOf(view, candidate.flag);
        const other = flagClasses.find((id) => id !== candidate.nullWhen);
        const isBoolean = flagClasses.includes("true") && flagClasses.includes("false");
        // The computed flag has the flag's own type: a test for a boolean, else a choice.
        const computed =
          flagClasses.length !== 2 || other === undefined
            ? ""
            : isBoolean
              ? `, and compute \`const ${flag} = ${data} ${candidate.nullWhen === "true" ? "===" : "!=="} null\``
              : `, and compute \`const ${flag} = ${data} === null ? ${candidate.nullWhen} : ${other}\``;
        // What the data holds at rest is `null` in this state, so the change sets it to `null`.
        const repair = repairOf(view, candidate.data);
        const changes =
          repair === undefined
            ? ""
            : `; ${CHANGES} ${String(repair.line)} does: it also sets ${repair.sets}`;
        ways.push({
          text: `combine them: hold \`${data}\` as \`${type} | null\`, \`null\` while ${isWords(flag, wordsOf(view, candidate.flag, [candidate.nullWhen]))}${computed}${changes}`,
        });
        break;
      }
      case "union": {
        if (same(candidate.table.variables)) ways.push(union());
        break;
      }
      case "keep": {
        const repair = repairOf(view);
        if (repair !== undefined) {
          ways.push({
            text: `keep both and also set ${repair.sets} at line ${String(repair.line)}`,
          });
        }
        break;
      }
    }
  }
  // A combined state cannot hold what a contradicting write leaves: the way says what it changes.
  const repair = repairOf(view);
  const seen = new Set<string>();
  const noted = ways
    .map((way): Way =>
      repair !== undefined && way.text.startsWith("combine them") && !way.text.includes(CHANGES)
        ? {
            ...way,
            text: `${way.text}; ${CHANGES} ${String(repair.line)} does: it also sets ${repair.sets}`,
          }
        : way,
    )
    .filter((way) => {
      const key = JSON.stringify(way);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  noted.push({ text: `keep both on purpose: \`// stateward-ignore ${RULE_ID}: <why>\`` });
  return noted;
}

const CHANGES = "this also changes what line";

/**
 * The first contradicting write's repair: what it must also set, and its line. `nulled` is a
 * state the way holds as `null` at rest: the repair sets it to `null`.
 */
function repairOf(view: GroupView, nulled?: string): { sets: string; line: number } | undefined {
  if (view.group.basis.set !== "settled") return undefined;
  const [contradiction] = view.group.basis.contradicting;
  if (contradiction === undefined) return undefined;
  const sets = view.group.variables
    .map((variable, index) => ({
      variable,
      from: contradiction.to[index],
      to: contradiction.repair[index],
    }))
    .filter((entry) => entry.from !== entry.to && entry.to !== undefined)
    .map(
      (entry) =>
        `\`${view.nameOf(entry.variable)}\` to ${entry.variable === nulled ? "`null`" : classWords(entry.to ?? "")}`,
    );
  const sourceFile = view.extracted.component.getSourceFile();
  return { sets: sets.join(" and "), line: lineOf(sourceFile, contradiction.at.start) };
}

/** The computed state and the expression that computes it from the state it follows. */
function derivedAssignment(
  view: GroupView,
  candidate: Extract<Candidate, { kind: "derive" }>,
  taken: ReadonlyMap<string, readonly string[]>,
): { target: string; expression: string } | undefined {
  const dependency = view.group.relations.dependencies.find(
    (entry) => entry.from === candidate.from && entry.to === candidate.variable,
  );
  if (dependency === undefined) return undefined;
  const values = [...new Set(dependency.table.map((row) => row.to))];
  const target = view.nameOf(candidate.variable);
  const from = view.nameOf(candidate.from);
  const all = taken.get(candidate.from) ?? [];
  if (values.length === 1 && values[0] !== undefined) return { target, expression: values[0] };
  if (values.length !== 2) return undefined;
  const isBoolean = values.includes("true") && values.includes("false");
  const shown = isBoolean ? "true" : values[0];
  const other = values.find((value) => value !== shown);
  if (shown === undefined || other === undefined) return undefined;
  const when = dependency.table.filter((row) => row.to === shown).map((row) => row.from);
  const { test } = describe(from, when, all);
  if (test === undefined) return undefined;
  return { target, expression: isBoolean ? test : `${test} ? ${shown} : ${other}` };
}

// ---- the notes: the table ----------------------------------------------------------------------

/** A run's name in a note: `save`, the render, or the function at line 12. */
function runWords(moment: CertificateMoment): string {
  if (moment.label === "render") return "the render";
  if (moment.label === "effect") return "the effect";
  if (moment.label === "cleanup") return "the effect's cleanup";
  if (moment.name.startsWith("the function at line")) return moment.name;
  // `promise.then(…)` names its function `promise.then callback`.
  const callback = /^(.*) callback$/.exec(moment.name)?.[1];
  return callback === undefined ? `\`${moment.name}\`` : `the \`${callback}\` callback`;
}

/** The step a run throws at, as a note says it: its code when short, else its callee. */
function stepWords(node: ts.Node): string {
  const text = node.getText();
  if (ts.isTaggedTemplateExpression(node)) return `the \`${node.tag.getText()}\` template`;
  if (!/[\n`]/.test(text) && text.length <= 40) return `\`${text}\``;
  if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
    const callee = node.expression.getText();
    if (!/[\n`]/.test(callee) && callee.length <= 40) return `\`${callee}(…)\``;
  }
  return "the code on its line";
}

/** Why an open state can change at any time, by the reason the model gives. */
const OPEN_WORDS: Readonly<Record<string, (state: string, setter: string) => string>> = {
  "setter-handed-out": (_state, setter) => `\`${setter}\` passed on`,
  "value-escapes": (state) => `\`${state}\` passed on`,
  "value-mutated": (state) => `a change to the array in \`${state}\``,
  updater: (_state, setter) => `an updater function passed to \`${setter}\``,
  "unlisted-reference": (_state, setter) => `a use of \`${setter}\` the rule does not follow`,
};

/** The smallest node of the component at a location, or undefined. */
function nodeAt(root: ts.Node, start: number, end: number): ts.Node | undefined {
  let found: ts.Node | undefined;
  const visit = (node: ts.Node): void => {
    if (node.getStart() > start || node.end < end) return;
    if (node.getStart() === start && node.end === end) found = node;
    ts.forEachChild(node, visit);
  };
  visit(root);
  return found;
}

/**
 * The reached rows with what reaches each, in the order the notes and the union list them: the
 * initial rows first, then by the first run that reaches them in the file.
 */
function reachedRows(
  view: GroupView,
  anchor: ts.Node,
  variables: readonly string[] = view.group.variables,
) {
  const rows = projected(view, view.group.reachable, variables);
  const reach = reachOf(view.certificate, variables, rows);
  const reached = rows.map((row) => {
    const words = reachWords(
      view,
      variables,
      row,
      reach.get(rowKey(row)) ?? { initial: false, moments: [] },
      anchor,
    );
    return { row, words };
  });
  return reached.sort((left, right) => left.words.at - right.words.at);
}

/** What reaches one row: the first run in the file, and how many more. */
function reachWords(
  view: GroupView,
  variables: readonly string[],
  row: StateTuple,
  reach: Reach,
  fallback: ts.Node,
): { text: string; node: ts.Node; at: number } {
  const { extracted } = view;
  const sourceFile = extracted.component.getSourceFile();
  const runs = new Map<string, CertificateMoment[]>();
  for (const moment of reach.moments) {
    const key = moment.label === "unknown" ? moment.id : `${moment.label}:${moment.name}`;
    runs.set(key, [...(runs.get(key) ?? []), moment]);
  }
  const place = (moment: CertificateMoment) => extracted.momentNodes.get(moment.id);
  const position = (moments: readonly CertificateMoment[]) =>
    Math.min(...moments.map((moment) => place(moment)?.node.getStart() ?? moment.at.start));
  const ordered = [...runs.values()].sort((left, right) => position(left) - position(right));
  const total = ordered.length + (reach.initial ? 1 : 0);
  const more = total > 1 ? `, and ${count(total - 1, "more place")}` : "";
  const [firstState] = variables;
  const initialNode = (firstState === undefined ? undefined : view.stateOf(firstState))?.binding
    .call;
  const [run] = ordered;
  if (reach.initial || run === undefined) {
    const node = initialNode ?? fallback;
    return { text: `the initial values${more}`, node, at: -1 };
  }
  const [first] = run;
  if (first === undefined) return { text: `the initial values${more}`, node: fallback, at: -1 };
  if (first.label === "unknown") {
    const write = first.writes[0];
    const state = write === undefined ? undefined : view.stateOf(write.variable);
    const words = OPEN_WORDS[first.name];
    const node =
      nodeAt(extracted.component, first.at.start, first.at.end) ?? state?.name ?? fallback;
    const what =
      words === undefined || state === undefined
        ? "a write the rule does not follow"
        : words(state.binding.state, state.binding.setter);
    return {
      text: `${what} (line ${String(lineOf(sourceFile, first.at.start))})${more}`,
      node,
      at: position(run),
    };
  }
  const plain = run.find((moment) => place(moment)?.throws !== true);
  const chosen = plain ?? first;
  const chosenPlace = place(chosen);
  const node = chosenPlace?.node ?? fallback;
  const thrown =
    plain === undefined && chosenPlace?.throws === true
      ? ts.isThrowStatement(chosenPlace.node)
        ? " when it throws"
        : ` when ${stepWords(chosenPlace.node)} throws`
      : "";
  // The line of the run's first write to a state the note names, where the row is made.
  const write = chosen.writes.find((entry) => variables.includes(entry.variable));
  const line =
    plain === undefined
      ? lineOf(sourceFile, node.getStart())
      : lineOf(sourceFile, write?.at.start ?? chosen.at.start);
  // What the run leaves as it was: the reason a row with something held is reached.
  const kept = variables.filter(
    (variable, index) =>
      !isUnset(view, variable, row[index] ?? "") &&
      !chosen.writes.some((write) => write.variable === variable),
  );
  const keeps = kept.length === 0 ? "" : ` keeps ${nameList(kept.map(view.nameOf))}`;
  // A function named by its line needs no second line.
  const name = chosen.name.startsWith("the function at line")
    ? chosen.name
    : `${runWords(chosen)} (line ${String(line)})`;
  return {
    text: `${name}${thrown}${keeps}${more}`,
    node,
    at: position(run),
  };
}

const MAX_ROWS = 6;

/**
 * The notes: every reached row with the code that reaches it, the initial ones first, up
 * to 6 (a row that holds a named state while another is unset always among them); then every row
 * never reached; then, for a contradicting write, the read that hides it.
 */
function notesOf(view: GroupView, named: readonly string[], anchor: ts.Node): Note[] {
  const { group, nameOf } = view;
  // A state that takes every class in a row says nothing about it, and is left out.
  const rowText = (row: readonly (readonly string[])[]) =>
    named
      .flatMap((variable, index) => {
        const classes = row[index] ?? [];
        return classes.length === domainOf(view, variable).length && row.length > 1
          ? []
          : [rowWords(nameOf(variable), wordsOf(view, variable, classes))];
      })
      .join(", ");
  // The rows over the states the finding names: the others are not part of its claim.
  const reached = reachedRows(view, anchor, named);
  const feared = ({ row }: (typeof reached)[number]) => {
    const unset = named.map((variable, slot) => isUnset(view, variable, row[slot] ?? ""));
    return unset.includes(true) && unset.includes(false);
  };
  const initial = (entry: (typeof reached)[number]) => entry.words.at < 0;
  const shown =
    reached.length <= MAX_ROWS
      ? reached
      : [
          ...reached.filter(initial),
          ...reached.filter((entry) => !initial(entry) && feared(entry)),
          ...reached.filter((entry) => !initial(entry) && !feared(entry)),
        ]
          .slice(0, MAX_ROWS)
          .sort((left, right) => reached.indexOf(left) - reached.indexOf(right));
  const notes: Note[] = shown.map(({ row, words }) => ({
    node: words.node,
    message: `${rowText(row.map((id) => [id]))}: ${words.text}`,
  }));
  const last = shown[shown.length - 1];
  if (reached.length > shown.length && last !== undefined) {
    notes.push({
      node: last.words.node,
      message: `and ${count(reached.length - shown.length, "more row")} reached`,
    });
  }
  if (named.length === group.variables.length && named.length > 2 && atMostOne(view, named)) {
    // Every row with two states set: one line says all of them.
    notes.push({
      node: anchor,
      message: `never: two or more of ${nameList(named.map(nameOf))} set at a time`,
    });
  } else {
    const seen = new Set(reached.map(({ row }) => rowKey(row)));
    const all = named.reduce<string[][]>(
      (rows, variable) => rows.flatMap((row) => domainOf(view, variable).map((id) => [...row, id])),
      [[]],
    );
    const never = merged(
      all.filter((row) => !seen.has(rowKey(row))).map((row) => row.map((id) => [id])),
      (slot) => domainOf(view, named[slot] ?? ""),
    );
    // A cell of a value no write gives is not a combination the code avoids, and is left out.
    const given = (slot: number, id: string) => reached.some((entry) => entry.row[slot] === id);
    const avoided = never.filter((cell) =>
      cell.every((classes, slot) => classes.some((id) => given(slot, id))),
    );
    for (const cell of avoided) notes.push({ node: anchor, message: `never: ${rowText(cell)}` });
  }
  if (group.basis.set === "settled") {
    const read = guardedRead(view, named);
    if (read !== undefined) notes.push(read);
  }
  return notes;
}

/** A read of a kept variable that shows only under a condition on another state of the group. */
function guardedRead(view: GroupView, named: readonly string[]): Note | undefined {
  const { extracted, group, nameOf } = view;
  const model = extracted.model;
  if (model.reads.kind !== "given") return undefined;
  for (const read of model.reads.reads) {
    if (!named.includes(read.variable) || read.guard.kind !== "when") continue;
    const condition = read.guard.conditions.find(
      (entry) => entry.variable !== read.variable && group.variables.includes(entry.variable),
    );
    const node = extracted.readNodes.get(read.at.start);
    const all = condition === undefined ? [] : domainOf(view, condition.variable);
    // A condition no class meets, or every class does, says nothing worth a note.
    if (
      condition === undefined ||
      node === undefined ||
      condition.classes.length === 0 ||
      condition.classes.length === all.length
    ) {
      continue;
    }
    return {
      node,
      message: `\`${nameOf(read.variable)}\` is shown only when ${isWords(nameOf(condition.variable), wordsOf(view, condition.variable, condition.classes))}`,
    };
  }
  return undefined;
}

// ---- the quick fix -----------------------------------------------------------------------------

/**
 * The derive fix: remove the computed state and its setter calls, and declare it as a constant
 * after the state it is computed from. Only when every setter call is a statement of its own,
 * the setter has no other use, and no read in the render comes before the new constant.
 */
function deriveFix(
  view: GroupView,
  types: TypeQueries,
  candidate: Extract<Candidate, { kind: "derive" }>,
): Fix | undefined {
  if (view.group.basis.set !== "reachable") return undefined;
  const assignment = derivedAssignment(view, candidate, takenIn(view, basisRows(view.group)));
  const target = view.stateOf(candidate.variable);
  const from = view.stateOf(candidate.from);
  if (assignment === undefined || target === undefined || from === undefined) return undefined;
  const sourceFile = view.extracted.component.getSourceFile();
  const targetStatement = target.declaration.parent.parent;
  const fromStatement = from.declaration.parent.parent;
  if (
    !ts.isVariableStatement(targetStatement) ||
    !ts.isVariableStatement(fromStatement) ||
    targetStatement.declarationList.declarations.length !== 1
  ) {
    return undefined;
  }
  const edits: { location: { file: string; start: number; end: number }; newText: string }[] = [];
  // The uses that make the edit unsafe; any one of them means no fix.
  const blockers: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && isRead(node) && node.text === target.binding.setter) {
      const set = setterCall(types, node.parent);
      if (set?.binding.call !== target.binding.call) {
        if (isOwnSetterName(types, node, target)) blockers.push(node);
        return;
      }
      const statement = set.call.parent;
      const [argument] = set.call.arguments;
      // Removing the call must not remove anything it does: its argument is a plain value.
      if (
        !ts.isExpressionStatement(statement) ||
        !ts.isBlock(statement.parent) ||
        (argument !== undefined && !isPlainValue(argument))
      ) {
        blockers.push(node);
        return;
      }
      edits.push({ location: lineSpan(sourceFile, statement), newText: "" });
    }
    if (
      ts.isIdentifier(node) &&
      isRead(node) &&
      node.text === target.binding.state &&
      node.end < fromStatement.end &&
      node.pos > targetStatement.end
    ) {
      // A read in the render before the new constant would read it before it is declared.
      blockers.push(node);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(view.extracted.component);
  if (blockers.length > 0) return undefined;
  const column = sourceFile.getLineAndCharacterOfPosition(
    fromStatement.getStart(sourceFile),
  ).character;
  edits.push({ location: lineSpan(sourceFile, targetStatement), newText: "" });
  edits.push({
    location: { file: sourceFile.fileName, start: fromStatement.end, end: fromStatement.end },
    newText: `\n${" ".repeat(column)}const ${assignment.target} = ${assignment.expression};`,
  });
  return {
    title: `Compute \`${target.binding.state}\` from \`${from.binding.state}\``,
    edits: edits.sort((left, right) => left.location.start - right.location.start),
  };
}

/** A value with no effect to compute: a literal, a name, a property read, or `!`/`-` of one. */
function isPlainValue(expression: ts.Expression): boolean {
  const value = ts.isParenthesizedExpression(expression) ? expression.expression : expression;
  if (ts.isIdentifier(value) || ts.isLiteralExpression(value)) return true;
  if (
    value.kind === ts.SyntaxKind.NullKeyword ||
    value.kind === ts.SyntaxKind.TrueKeyword ||
    value.kind === ts.SyntaxKind.FalseKeyword ||
    value.kind === ts.SyntaxKind.ThisKeyword
  ) {
    return true;
  }
  if (ts.isPropertyAccessExpression(value)) return isPlainValue(value.expression);
  if (ts.isPrefixUnaryExpression(value)) {
    return (
      [ts.SyntaxKind.ExclamationToken, ts.SyntaxKind.MinusToken].includes(value.operator) &&
      isPlainValue(value.operand)
    );
  }
  return false;
}

function isOwnSetterName(types: TypeQueries, node: ts.Identifier, target: ComponentState): boolean {
  const symbol = types.valueSymbolAt(node);
  const declaration = symbol === undefined ? undefined : types.declarationOf(symbol)?.node;
  return declaration?.parent.parent === target.declaration;
}

/** A statement with its whole line, when it is alone on its line. */
function lineSpan(
  sourceFile: ts.SourceFile,
  node: ts.Node,
): { file: string; start: number; end: number } {
  const text = sourceFile.text;
  const start = node.getStart(sourceFile);
  let lineStart = start;
  while (lineStart > 0 && (text[lineStart - 1] === " " || text[lineStart - 1] === "\t"))
    lineStart--;
  let lineEnd = node.end;
  while (lineEnd < text.length && (text[lineEnd] === " " || text[lineEnd] === "\t")) lineEnd++;
  const alone =
    (lineStart === 0 || text[lineStart - 1] === "\n") &&
    (lineEnd === text.length || text[lineEnd] === "\n");
  return alone
    ? { file: sourceFile.fileName, start: lineStart, end: Math.min(lineEnd + 1, text.length) }
    : { file: sourceFile.fileName, start, end: node.end };
}

// ---- the evidence ------------------------------------------------------------------------------

function checkedCertificate(model: StateModel, group: CheckedGroup): Certificate {
  const certificate = buildCertificate(model, group);
  const verdict = checkCertificate(certificate);
  if (verdict.kind === "rejected") {
    // The analysis and the kernel disagree: a fault in stateward, reported as a rule failure.
    throw new Error(
      `the state model's certificate for ${model.scope} was rejected: ${verdict.failures
        .map((failure) => `${failure.check}: ${failure.detail}`)
        .join("; ")}`,
    );
  }
  return certificate;
}

// ---- the rule ----------------------------------------------------------------------------------

/** The first write to the group's states whose value TypeScript takes on the code's word. */
function typeGapOf(model: StateModel, variables: readonly string[]): StateWrite | undefined {
  return [...model.initial.writes, ...model.moments.flatMap((moment) => moment.writes)]
    .filter((write) => variables.includes(write.variable) && write.trust.kind === "type-gap")
    .sort((left, right) => left.at.start - right.at.start)[0];
}

export const combineStates = defineRule({
  kind: "file",
  meta: {
    description:
      "Two or more `useState` values of one component that the code only ever sets in some combinations: one state would hold exactly those combinations.",
    summary: "`useState` values set only in some combinations, which one state would hold",
    defaultSeverity: "info",
    tier: "convention",
    group: "state",
    needsTypes: { library: "React", modules: ["react"] },
    options: {
      components: option.string({
        default: "all",
        oneOf: ["all", "marked"],
        description:
          'Which components to read: "all", or "marked" for only those with `// stateward-check <rule>` above them.',
      }),
      suggestions: option.number({
        default: 2,
        min: 1,
        max: 3,
        integer: true,
        description: "How many ways to combine the states each finding lists, 1 to 3.",
      }),
      severities: option.severities({
        kinds: {
          "never-reached":
            "combinations no write of the component reaches (one state follows from another, or states never set together)",
          "contradicting-write": "a write that leaves the combinations every other write keeps",
        },
        description: "The severity of each kind of finding.",
      }),
    },
    explain: EXPLAIN,
  },
  check(ctx) {
    const { sourceFile, types, options } = ctx;
    for (const component of componentsIn(sourceFile)) {
      if (
        options.components === "marked" &&
        !checkedRulesAt(sourceFile, declaringStatement(component)).includes(RULE_ID)
      ) {
        continue;
      }
      const extracted = extractComponent(types, component);
      if (extracted === undefined) continue;
      const notChecked = (
        states: readonly ComponentState[],
        reason: string,
        hint: string,
        node?: ts.Node,
      ) => {
        ctx.unknown({
          message: `not checked: which combinations ${shortList(states.map((state) => state.binding.state))} take: ${reason}`,
          hint,
          node: node ?? states[0]?.name ?? component,
        });
      };
      if (extracted.kind === "not-checked") {
        notChecked(extracted.states, extracted.reason, LIMIT_HINT);
        continue;
      }
      const unknown = extracted.unknownSetWithOthers;
      const [firstUnknown] = unknown;
      if (firstUnknown !== undefined) {
        ctx.unknown({
          message: unknownMessage(unknown, (node) => lineOf(sourceFile, node.getStart())),
          hint: unknownHint(unknown),
          node: firstUnknown.name,
        });
      }
      if (extracted.model.variables.length < 2) continue;
      const analysis = analyzeStateModel(extracted.model, { suggestions: options.suggestions });
      if (analysis.kind === "invalid-model") {
        // A setter call the model lost: a limit of stateward, said instead of guessed.
        notChecked(
          extracted.states,
          `the rule could not follow every setter call in \`${extracted.name}\``,
          LIMIT_HINT,
        );
        continue;
      }
      const byId = new Map(extracted.states.map((state) => [state.id, state]));
      for (const group of analysis.groups) {
        const states = group.variables.flatMap((variable) => byId.get(variable) ?? []);
        const [firstState] = states;
        if (firstState === undefined) continue;
        if (group.kind === "not-checked") {
          notChecked(
            states,
            `${String(states.length)} states have more than ${String(group.reason.cap)} combinations`,
            "states set in one function are checked together: set fewer of them in one function, or add an ignore comment above the component",
          );
          continue;
        }
        const [top] = group.suggestions;
        if (top === undefined) continue;
        const gap = typeGapOf(extracted.model, group.variables);
        if (gap?.trust.kind === "type-gap") {
          const line = lineOf(sourceFile, gap.at.start);
          const name = byId.get(gap.variable)?.binding.state ?? gap.variable;
          const form = GAP_FORMS[gap.trust.form] ?? { words: gap.trust.form, hint: LIMIT_HINT };
          notChecked(
            states,
            `line ${String(line)} sets \`${name}\` through ${form.words}`,
            form.hint,
            extracted.setterCalls.get(gap.at.start),
          );
          continue;
        }
        const certificate = checkedCertificate(extracted.model, group);
        const view: GroupView = {
          extracted,
          group,
          certificate,
          nameOf: (variable) => byId.get(variable)?.binding.state ?? variable,
          stateOf: (variable) => byId.get(variable),
        };
        const fix = top.kind === "derive" ? deriveFix(view, types, top) : undefined;
        const named = namedOf(view, top);
        const anchorVariable = anchorOf(view, top);
        const anchor =
          (anchorVariable === undefined ? undefined : byId.get(anchorVariable)?.name) ??
          firstState.name;
        const node = contradictionOf(view)?.call ?? anchor;
        ctx.report({
          message: headlineOf(view, named),
          hint: waysHint(waysOf(view, group.suggestions, named, node)),
          node,
          findingKind: group.basis.set === "settled" ? "contradicting-write" : "never-reached",
          related: notesOf(view, named, node),
          ...(fix === undefined ? {} : { fixes: [fix] }),
          evidence: certificate,
        });
      }
    }
  },
});
