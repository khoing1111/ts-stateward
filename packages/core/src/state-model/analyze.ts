/*
 * The analysis of one scope's state model: groups, the reachable set, the set the relations are
 * read on, the relations and the ranked candidates. Pure and deterministic (SW5): the result does
 * not depend on the order of the model's lists.
 */
import { candidatesOf } from "./candidates.js";
import { at, indexModel, withoutConstants, type IndexedModel } from "./normalize.js";
import {
  decode,
  groupsOf,
  initialCodes,
  makeGroup,
  reachableCodes,
  slotWrites,
  type Group,
} from "./reachable.js";
import { basisOf, relationsOf, type GroupContext } from "./relations.js";
import type {
  Basis,
  GroupResult,
  Relations,
  StateAnalysis,
  StateModel,
  StateModelOptions,
  StateTuple,
} from "./types.js";

export const STATE_MODEL_DEFAULTS = {
  maxCombinations: 4096,
  suggestions: 2,
} satisfies Required<StateModelOptions>;

/** The group of the given variables, with its moments and initial tuples. */
export function groupContext(model: IndexedModel, members: readonly number[]): GroupContext {
  const group = makeGroup(model, members);
  return {
    model,
    group,
    moments: model.moments
      .map((moment) => ({ moment, writes: slotWrites(group, moment.writes) }))
      .filter((entry) => entry.writes.length > 0),
    start: initialCodes(group, model.initial),
  };
}

export function tupleIds(model: IndexedModel, group: Group, code: number): StateTuple {
  return decode(group, code).map(
    (value, slot) => at(at(model.variables, at(group.members, slot)).classes, value).id,
  );
}

/** Analyzes one scope's state model. A model that does not hold together lists its problems. */
export function analyzeStateModel(
  model: StateModel,
  options: StateModelOptions = {},
): StateAnalysis {
  const checked = indexModel(model);
  if (checked.kind === "invalid") {
    return { kind: "invalid-model", scope: model.scope, problems: checked.problems };
  }
  // A constant takes part in no relation: the groups are read without it.
  const indexed = indexModel(withoutConstants(model));
  if (indexed.kind === "invalid") {
    return { kind: "invalid-model", scope: model.scope, problems: indexed.problems };
  }
  const cap = Math.max(
    1,
    Math.floor(options.maxCombinations ?? STATE_MODEL_DEFAULTS.maxCombinations),
  );
  const suggestions = Math.min(
    3,
    Math.max(1, Math.floor(options.suggestions ?? STATE_MODEL_DEFAULTS.suggestions)),
  );
  const groups = groupsOf(indexed.model).map((members): GroupResult => {
    const context = groupContext(indexed.model, members);
    const { group } = context;
    const variables = members.map((member) => at(indexed.model.variables, member).id);
    if (group.size > cap) {
      return {
        kind: "not-checked",
        variables,
        reason: { kind: "over-cap", combinations: group.size, cap },
      };
    }
    const reachable = reachableCodes(
      group,
      context.start,
      context.moments.map((groupMoment) => groupMoment.writes),
    );
    const basisCodes = basisOf(context);
    const codes = basisCodes.set === "settled" ? basisCodes.codes : reachable;
    const relations = relationsOf(group, codes);
    const ids = (code: number) => tupleIds(indexed.model, group, code);
    const reached = new Set(reachable);
    const unreachable: StateTuple[] = [];
    for (let code = 0; code < group.size; code++)
      if (!reached.has(code)) unreachable.push(ids(code));
    const contradicting = basisCodes.set === "settled" ? basisCodes.contradicting : [];
    const basis: Basis =
      basisCodes.set === "reachable"
        ? basisCodes
        : {
            set: "settled",
            tuples: codes.map(ids),
            contradicting: contradicting.map((contradiction) => ({
              moment: contradiction.moment.id,
              at: contradiction.moment.at,
              from: ids(contradiction.from),
              to: ids(contradiction.to),
              repair: ids(contradiction.repair),
              looks: contradiction.looks,
            })),
          };
    const name = (slot: number) => at(variables, slot);
    const classId = (slot: number, value: number) =>
      at(at(indexed.model.variables, at(members, slot)).classes, value).id;
    const publicRelations: Relations = {
      outside: relations.outside.map(ids),
      constants: relations.constants.map((entry) => ({
        variable: name(entry.slot),
        class: classId(entry.slot, entry.value),
      })),
      dependencies: relations.dependencies.map((dependency) => ({
        from: name(dependency.from),
        to: name(dependency.to),
        table: dependency.table.map(([from, to]) => ({
          from: classId(dependency.from, from),
          to: classId(dependency.to, to),
        })),
      })),
      exclusions: relations.exclusions.map((exclusion) => ({
        a: name(exclusion.a),
        aRest: classId(exclusion.a, exclusion.aRest),
        b: name(exclusion.b),
        bRest: classId(exclusion.b, exclusion.bRest),
      })),
      independent: relations.independent.map((pair) => ({ a: name(pair.a), b: name(pair.b) })),
    };
    return {
      kind: "checked",
      variables,
      reachable: reachable.map(ids),
      unreachable,
      basis,
      relations: publicRelations,
      suggestions: candidatesOf({
        model: indexed.model,
        group,
        codes,
        start: context.start,
        contradicting,
        relations,
        suggestions,
      }),
    };
  });
  return { kind: "analyzed", scope: model.scope, groups };
}
