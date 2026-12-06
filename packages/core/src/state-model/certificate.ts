/*
 * Builds the certificate of one checked group: what the kernel (kernel.ts) needs to re-check the
 * group's claim and its first candidate without the analysis.
 */
import type { Certificate, CertificateMoment } from "./types.js";
import { indexModel, withoutConstants, type IndexedMoment } from "./normalize.js";
import type { CheckedGroup, StateModel, StateRead } from "./types.js";

function certificateMoment(moment: IndexedMoment): CertificateMoment {
  return {
    id: moment.id,
    label: moment.label,
    name: moment.name,
    at: moment.at,
    endsBy: moment.endsBy,
    writes: moment.sources,
  };
}

/** The certificate of `group`, a checked group of `analyzeStateModel(model)`. */
export function buildCertificate(model: StateModel, group: CheckedGroup): Certificate {
  const indexed = indexModel(withoutConstants(model));
  if (indexed.kind === "invalid") {
    throw new Error(
      `state model: the model of ${model.scope} is invalid: ${indexed.problems.join("; ")}`,
    );
  }
  const { model: indexedModel } = indexed;
  const inGroup = new Set(group.variables);
  const variables = indexedModel.variables.filter((variable) => inGroup.has(variable.id));
  const initial = certificateMoment(indexedModel.initial);
  const reads: Certificate["reads"] =
    model.reads.kind === "not-given"
      ? model.reads
      : {
          kind: "given",
          reads: model.reads.reads
            .filter((read) => inGroup.has(read.variable))
            .map((read): StateRead => ({
              ...read,
              // A condition on a variable outside the group may hold; it is left out.
              guard:
                read.guard.kind === "always"
                  ? read.guard
                  : {
                      kind: "when",
                      conditions: read.guard.conditions.filter((guardCondition) =>
                        inGroup.has(guardCondition.variable),
                      ),
                    },
            })),
        };
  // Independence is the analysis's own grouping; the certificate claims only what the kernel checks.
  const { outside, dependencies, exclusions } = group.relations;
  const relations = { outside, dependencies, exclusions };
  const [chosen] = group.suggestions;
  return {
    format: 1,
    scope: indexedModel.scope,
    variables,
    initial: {
      ...initial,
      label: "initial",
      writes: initial.writes.filter((write) => inGroup.has(write.variable)),
    },
    moments: indexedModel.moments
      .filter((moment) => moment.sources.some((write) => inGroup.has(write.variable)))
      .map(certificateMoment),
    writeSites: indexedModel.writeSites.filter((site) => inGroup.has(site.variable)),
    open: indexedModel.open.filter((entry) => inGroup.has(entry.variable)),
    reads,
    tuples: group.basis.set === "settled" ? group.basis.tuples : group.reachable,
    claim:
      group.basis.set === "settled"
        ? {
            set: "settled",
            relations,
            contradicting: group.basis.contradicting.map((contradictingWrite) => ({
              moment: contradictingWrite.moment,
              repair: contradictingWrite.repair,
            })),
          }
        : { set: "reachable", relations },
    candidate: chosen ?? { kind: "none" },
  };
}
