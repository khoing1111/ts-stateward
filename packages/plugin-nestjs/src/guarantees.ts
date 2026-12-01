// The guarantees the pack proves, for `stateward guarantees` and the editor: each is the strict
// form of a rule, listed from that rule's summaries with the same pure functions its check uses,
// so the list and the findings never disagree.
import { declarationId } from "@stateward/core";
import type {
  CoveredPlace,
  EditorContributions,
  Json,
  Location,
  StatedGuarantee,
  UncheckedPlace,
} from "@stateward/core";
import { authOf, routeText } from "./auth.js";
import { configFindings } from "./config.js";
import { currentUserFindings, keyOf, userReadsIn } from "./current-user.js";
import type { FileModel } from "./model.js";
import { projectOf } from "./project.js";
import { RULE_ID as INPUT_ID } from "./received.js";
import { singletonsOf } from "./scope.js";
import { invariantAt } from "./stated.js";

type Guarantees = NonNullable<EditorContributions["guarantees"]>;

export const AUTH_ID = "nestjs/convention/unauthenticated-route";
export const SCOPE_ID = "nestjs/singleton-becomes-request-scoped";
export const CONFIG_ID = "nestjs/config-type-mismatch";

const ROUTE = { one: "route", many: "routes" } as const;

function isFileModel(value: Json): value is Json & FileModel {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Array.isArray(new Map<string, Json>(Object.entries(value)).get("controllers"))
  );
}

/** The files of the summaries a rule produced in the last check; undefined when it did not run. */
function filesOf(
  input: Parameters<Guarantees>[0],
  ruleId: string,
): ReadonlyMap<string, FileModel> | undefined {
  const summaries = input.projectSummaries(ruleId);
  if (summaries === undefined) return undefined;
  const files = new Map<string, FileModel>();
  for (const [file, summary] of summaries) if (isFileModel(summary)) files.set(file, summary);
  return files;
}

function stated(
  input: Omit<StatedGuarantee, "declaration" | "location"> & { location: Location },
): StatedGuarantee {
  return { ...input, declaration: declarationId(input.location) };
}

const NEST: StatedGuarantee["source"] = { kind: "shipped", package: "@nestjs/core" };

export const guarantees: Guarantees = (input) =>
  [
    ...inputGuarantees(input),
    ...authGuarantees(input),
    ...scopeGuarantees(input),
    ...configGuarantees(input),
  ].sort((a, b) =>
    a.location.file !== b.location.file
      ? a.location.file < b.location.file
        ? -1
        : 1
      : a.location.start - b.location.start || (a.guarantee < b.guarantee ? -1 : 1),
  );

/** The invariant on what handlers receive, and `current-user-type` for each Passport strategy. */
const inputGuarantees: Guarantees = (input) => {
  const summaries = filesOf(input, INPUT_ID);
  if (summaries === undefined) return [];
  const { files, model } = projectOf(summaries);
  const at = invariantAt(files, model.routes);
  const auth = authOf(files, model.routes);
  const users = currentUserFindings(files, auth.routes, at);
  const list: StatedGuarantee[] = [];
  if (at !== undefined) {
    list.push(
      stated({
        guarantee: "handler-input",
        source: NEST,
        marker: "pack invariant",
        name: "handler parameters get their declared types",
        location: at,
        ruleId: INPUT_ID,
        promise:
          "each handler parameter gets the type it declares, as `nestjs/input-type-mismatch` checks it, for routes whose pipes stateward reads; what DTO validators accept is `nestjs/validator-type-mismatch`'s, outside this guarantee",
        covers: ROUTE,
        covered: model.routes.map((view) => ({
          name: routeText(view),
          location: view.route.location,
        })),
      }),
    );
  }
  for (const strategy of files.flatMap((file) => file.strategies)) {
    list.push(
      stated({
        guarantee: "current-user-type",
        source: {
          kind: "type",
          name: strategy.user.kind === "typed" ? strategy.user.text : "no declared type",
        },
        marker: strategy.user.kind === "typed" ? strategy.user.text : "no declared type",
        name: `${strategy.name}.validate()`,
        location: strategy.location,
        ruleId: INPUT_ID,
        promise:
          "each current-user parameter of the routes it authenticates has the type `validate()` returns",
        covers: ROUTE,
        covered: users.covered.get(keyOf(strategy.location)) ?? [],
        // A name that is not a literal: which routes it authenticates is not read.
        unchecked:
          strategy.strategy === null
            ? [
                {
                  location: strategy.location,
                  reason: `which routes \`${strategy.name}\` authenticates: its name is not a string literal`,
                },
              ]
            : (users.covered.get(keyOf(strategy.location)) ?? []).length === 0
              ? userReadsIn(files, auth.routes, `${strategy.name}.validate()`)
              : [],
      }),
    );
  }
  return list;
};

/** The invariant "every route runs an authentication guard or is marked public", and `guard-sets-user`. */
const authGuarantees: Guarantees = (input) => {
  const summaries = filesOf(input, AUTH_ID);
  if (summaries === undefined) return [];
  const { files, model } = projectOf(summaries);
  const at = invariantAt(files, model.routes);
  const auth = authOf(files, model.routes);
  const list: StatedGuarantee[] = [];
  // Listed only once the project states an authenticating guard: with nothing stated the rule
  // reads nothing, so it proves nothing.
  if (at !== undefined && auth.states) {
    list.push(
      stated({
        guarantee: "route-authenticated",
        source: NEST,
        marker: "pack invariant",
        name: "every route is authenticated or public",
        location: at,
        ruleId: AUTH_ID,
        promise:
          "every route declared in the project runs a guard the project states as authenticating, or is marked public; routes of controllers from packages are not covered",
        covers: ROUTE,
        covered: model.routes.map((view) => ({
          name: routeText(view),
          location: view.route.location,
        })),
      }),
    );
  }
  for (const guard of files.flatMap((file) => file.markedGuards)) {
    const covered: CoveredPlace[] = auth.routes
      .filter((route) =>
        route.authenticating.some((one) => one.guard.kind === "class" && one.guard.id === guard.id),
      )
      .map((route) => ({ name: routeText(route.view), location: route.view.route.location }));
    list.push(
      stated({
        guarantee: "guard-sets-user",
        source: { kind: "marker" },
        marker: guard.marker,
        name: guard.name,
        location: guard.location,
        ruleId: AUTH_ID,
        promise: "the guard lets a request through only after setting `request.user`",
        covers: ROUTE,
        covered,
      }),
    );
  }
  return list;
};

/** `singleton` for each provider stated `Scope.DEFAULT`, or that Nest makes a singleton. */
const scopeGuarantees: Guarantees = (input) => {
  const summaries = filesOf(input, SCOPE_ID);
  if (summaries === undefined) return [];
  const { files } = projectOf(summaries);
  return singletonsOf(files).map(({ provider, why }) =>
    stated({
      guarantee: "singleton",
      source: NEST,
      marker: why,
      name: provider.name,
      location: provider.location,
      ruleId: SCOPE_ID,
      promise: "Nest builds one instance of it, at startup",
      covers: { one: "provider", many: "providers" },
      covered: [{ name: provider.name, location: provider.location }],
    }),
  );
};

/** `typed-config` for each `ConfigModule.forRoot({ validate })` with a declared type, and each Joi schema. */
const configGuarantees: Guarantees = (input) => {
  const summaries = filesOf(input, CONFIG_ID);
  if (summaries === undefined) return [];
  const { files } = projectOf(summaries);
  const found = configFindings(files);
  const configs = files.map((file) => file.config);
  const reads: CoveredPlace[] = configs
    .flatMap((config) => config.reads)
    .map((read) => ({ name: read.written, location: read.location }));
  const unchecked: UncheckedPlace[] = [
    ...found.infos.map((one) => ({
      location: one.location,
      reason: `whether ${one.message.replace(" returns `any`: ", " matches the config type: ")}`,
    })),
    ...configs
      .flatMap((config) => config.envReads)
      .map((one) => ({
        location: one.location,
        reason: `whether \`${one.written}\` matches the config type: it is read outside the config`,
      })),
  ];
  return [
    ...configs
      .flatMap((config) => config.validated)
      .slice(0, 1)
      .map((validated) =>
        stated({
          guarantee: "typed-config",
          source: { kind: "type", name: validated.name },
          marker: validated.name,
          name: "ConfigModule.forRoot({ validate })",
          location: validated.location,
          ruleId: CONFIG_ID,
          promise: `every \`ConfigService\` read matches \`${validated.name}\``,
          covers: { one: "read", many: "reads" },
          covered: reads,
          unchecked,
        }),
      ),
    ...configs
      .flatMap((config) => config.joi)
      .map((location) =>
        stated({
          guarantee: "typed-config",
          source: { kind: "shipped", package: "joi" },
          marker: "validationSchema",
          name: "ConfigModule.forRoot({ validationSchema })",
          location,
          ruleId: CONFIG_ID,
          promise: "every `ConfigService` read matches the validated config",
          covers: { one: "read", many: "reads" },
          covered: reads,
        }),
      ),
  ];
};
