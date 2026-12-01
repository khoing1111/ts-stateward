// `current-user-type`: the type of each current-user parameter against what the authentication
// guards of its route set on the request: the `validate()` of the Passport strategies behind them,
// or a guard's own `handleRequest`. Pure: `nestjs/input-type-mismatch` reports from it, and the
// guarantee lists the same places, so the two never disagree.
import type { CoveredPlace, Location } from "@stateward/core";
import { routeText } from "./auth.js";
import type { RouteAuth } from "./auth.js";
import type { FileModel, StrategyModel, UserParam, UserType, UserTypeMember } from "./model.js";
import type { Problem } from "./received.js";
import { setsUser, userMiddleware, userPropertyOf, userReadsOf } from "./request-user.js";
import type { UserProperty } from "./request-user.js";
import { interceptorsOf } from "./responses.js";

export type Linked = { against: Location[]; stated?: true };

export type CurrentUserResult = {
  problems: (Problem & Linked)[];
  unknowns: ({ message: string; hint: string; location: Location } & Linked)[];
  /** By strategy (`keyOf(StrategyModel.location)`), the parameters it sets, proven or not. */
  covered: Map<string, CoveredPlace[]>;
};

/** What sets the user on a route: its type, the function that gives it, and the strategy stated. */
type Setter = { label: string; user: UserType; strategy: StrategyModel | null };

export function keyOf(location: Location): string {
  return `${location.file}#${String(location.start)}`;
}

type Verdict = { kind: "yes" } | { kind: "no" } | { kind: "unknown" };
const YES: Verdict = { kind: "yes" };
const NO: Verdict = { kind: "no" };
const UNKNOWN: Verdict = { kind: "unknown" };

/** A type text whose meaning does not depend on a declaration: a keyword or a literal. */
const PLAIN =
  /^(?:string|number|boolean|bigint|null|undefined|true|false|"[^"|]*"|'[^'|]*'|-?\d+(?:\.\d+)?)$/;

function partsOf(text: string): string[] {
  return text.split("|").map((part) => part.trim());
}

/**
 * Whether a property typed `given` fits one typed `wanted`. Only plain types (keywords and
 * literals) are compared by their text: every member given must be among the members wanted, so
 * `string | undefined` does not fit `string`. Any other text names a declaration that may differ
 * (two `Profile` types): not decided.
 */
function propertyFits(wanted: { text: string; open: boolean }, given: string): Verdict {
  if (wanted.open) return YES;
  const want = partsOf(wanted.text);
  const give = partsOf(given);
  if (![...want, ...give].every((part) => PLAIN.test(part))) return UNKNOWN;
  const widened = (part: string): string =>
    part.startsWith('"') || part.startsWith("'")
      ? "string"
      : /^-?\d/.test(part)
        ? "number"
        : part === "true" || part === "false"
          ? "boolean"
          : part;
  return give.every((part) => want.includes(part) || want.includes(widened(part))) ? YES : NO;
}

/**
 * Whether a value of type `value` is accepted where `param` is declared: the same declaration,
 * or, structurally, every property the parameter requires is given with a type that fits.
 */
function memberAccepts(param: UserTypeMember, value: UserTypeMember): Verdict {
  if (param.any) return YES;
  if (param.id !== null && param.id === value.id) return YES;
  if (param.properties === null || value.properties === null) {
    if (param.properties === null && value.properties === null) {
      return propertyFits({ text: param.text, open: param.any }, value.text);
    }
    // A plain type against an object type never matches.
    return PLAIN.test(param.text) || PLAIN.test(value.text) ? NO : UNKNOWN;
  }
  let verdict: Verdict = YES;
  for (const wanted of param.properties) {
    const given = value.properties.find((one) => one.name === wanted.name);
    if (given === undefined) {
      if (wanted.optional) continue;
      return NO;
    }
    if (!wanted.optional && given.optional) return NO;
    const fits = propertyFits(wanted, given.text);
    if (fits.kind === "no") return NO;
    if (fits.kind === "unknown") verdict = UNKNOWN;
  }
  return verdict;
}

/** Whether a parameter's type accepts one member of what is set (`null` and `undefined` included). */
function accepts(param: UserParam, value: UserTypeMember): Verdict {
  if (param.any) return YES;
  if (value.builtin === "undefined") return param.acceptsUndefined ? YES : NO;
  if (value.builtin === "null") return param.acceptsNull ? YES : NO;
  const verdicts = param.members.map((member) => memberAccepts(member, value));
  if (verdicts.some((one) => one.kind === "yes")) return YES;
  return verdicts.every((one) => one.kind === "no") ? NO : UNKNOWN;
}

/** The strategies a route's authentication guards run, and what each sets; undefined: none authenticates. */
function settersOf(
  route: RouteAuth,
  byName: ReadonlyMap<string, StrategyModel[]>,
  context: Context,
): {
  setters: Setter[];
  unread: { reason: string; hint: string; location: Location | null } | null;
} {
  const setters: Setter[] = [];
  // Another class that assigns `.user` on the route replaces what the strategy set.
  const other =
    route.guards.find(
      ({ guard }) =>
        guard.kind === "class" &&
        guard.authenticates === "no" &&
        setsUser(guard.assigns, context.property),
    )?.guard ??
    interceptorsOf(context.files, route.view).find(
      (one) => one.kind === "project" && setsUser(one.assigns, context.property),
    ) ??
    context.middleware[0];
  if (other !== undefined && "name" in other) {
    return {
      setters,
      unread: {
        reason: `\`${other.name}\` also sets \`request.user\``,
        hint: `set the user in one place: the strategy's \`validate()\`, or \`${other.name}\` alone`,
        location: other.location,
      },
    };
  }
  for (const { guard } of route.authenticating) {
    if (guard.kind === "class" && guard.user !== null) {
      setters.push({ label: `${guard.name}.handleRequest()`, user: guard.user, strategy: null });
      continue;
    }
    const strategy =
      guard.kind === "passport" ? guard.strategy : guard.kind === "class" ? guard.strategy : null;
    if (strategy === null) {
      const name = guard.kind === "class" ? guard.name : guard.written;
      return {
        setters,
        unread:
          guard.kind === "class" && guard.authenticates === "marked"
            ? {
                reason: `\`${name}\` sets \`request.user\` itself`,
                hint: `type \`request.user\` where \`${name}\` sets it, or authenticate with a Passport strategy`,
                location: guard.location,
              }
            : {
                reason: `the strategy name of \`${name}\` is not a string literal`,
                hint: 'write the strategy name as a string literal: `AuthGuard("jwt")`',
                location: null,
              },
      };
    }
    const found = byName.get(strategy) ?? [];
    const [unnamed] = context.unnamed;
    if (found.length === 0 && unnamed !== undefined) {
      return {
        setters,
        unread: {
          reason: `the strategy name of \`${unnamed.name}\` is not a string literal`,
          hint: `name the strategy with a string literal: \`PassportStrategy(Strategy, "${strategy}")\``,
          location: null,
        },
      };
    }
    if (found.length === 0) {
      return {
        setters,
        unread: {
          reason: `no Passport strategy named \`${strategy}\` is in the project`,
          hint: `name the strategy: \`PassportStrategy(Strategy, "${strategy}")\``,
          location: null,
        },
      };
    }
    for (const one of found) {
      setters.push({ label: `${one.name}.validate()`, user: one.user, strategy: one });
    }
  }
  return { setters, unread: null };
}

/** What the setters of every route are read against: the project's files, and what it holds. */
type Context = {
  files: readonly FileModel[];
  /** Strategies whose name is not a literal: a route's name may be theirs. */
  unnamed: readonly StrategyModel[];
  middleware: readonly { name: string; location: Location }[];
  property: UserProperty;
};

/** The strategies the authentication guards of a route run, by their names. */
function strategiesOf(
  route: RouteAuth,
  byName: ReadonlyMap<string, StrategyModel[]>,
): StrategyModel[] {
  return route.authenticating.flatMap(({ guard }) => {
    const name =
      guard.kind === "passport" ? guard.strategy : guard.kind === "class" ? guard.strategy : null;
    return name === null ? [] : (byName.get(name) ?? []);
  });
}

/** `user: User`, as a message names the parameter. */
function paramText(param: UserParam): string {
  return `${param.name}: ${param.declared}`;
}

/**
 * Every current-user parameter of every route against what its authentication guards set:
 * `invariant` is the pack's statement "what a handler receives is what its types say", which
 * every finding is also against.
 */
export function currentUserFindings(
  files: readonly FileModel[],
  routes: readonly RouteAuth[],
  invariant: Location | undefined,
): CurrentUserResult {
  const result: CurrentUserResult = { problems: [], unknowns: [], covered: new Map() };
  const strategies = files.flatMap((file) => file.strategies);
  const byName = new Map<string, StrategyModel[]>();
  for (const one of strategies) {
    if (one.strategy !== null) byName.set(one.strategy, [...(byName.get(one.strategy) ?? []), one]);
  }
  const property = userPropertyOf(files);
  const base = invariant === undefined ? [] : [invariant];
  const cover = (strategy: StrategyModel, place: CoveredPlace): void => {
    const key = keyOf(strategy.location);
    const known = result.covered.get(key) ?? [];
    if (!known.some((one) => keyOf(one.location) === keyOf(place.location))) {
      result.covered.set(key, [...known, place]);
    }
  };
  const context: Context = {
    files,
    unnamed: strategies.filter((one) => one.strategy === null),
    middleware: userMiddleware(files, property),
    property,
  };
  for (const route of routes) {
    if (route.authenticating.length === 0) continue;
    const text = routeText(route.view);
    // Each strategy covers the routes it authenticates; a `request.user` read off `@Req()` is
    // typed by the request's type, not by `validate()`: not checked.
    const behind = strategiesOf(route, byName);
    for (const strategy of behind) {
      cover(strategy, { name: text, location: route.view.route.location });
    }
    for (const read of userReadsOf(route.view.route.userReads, property)) {
      if (read.written.startsWith("@") || behind.length === 0) continue;
      result.unknowns.push({
        message: `not checked: whether \`${read.written}\` on \`${text}\` is what its guard sets: it is read off the request object`,
        hint: "read the user with a current-user decorator: `@CurrentUser() user: User`",
        location: read.location,
        against: [...base, ...behind.map((one) => one.location)],
      });
    }
    for (const param of route.view.route.userParams) {
      const head = `whether \`${paramText(param)}\` on \`${text}\` is what its guard sets`;
      if (property.kind === "unread") {
        result.unknowns.push({
          message: `not checked: ${head}: ${property.reason}`,
          hint: property.hint,
          location: param.location,
          against: base,
        });
        continue;
      }
      if (param.key !== property.key) {
        if (param.key !== "user") continue;
        result.problems.push({
          message: `\`${param.name}\` on \`${text}\` is always \`undefined\`: Passport sets \`request.${property.key}\``,
          hint: `read \`request.${property.key}\` in \`${param.written}\``,
          location: param.location,
          related: [],
          against: base,
        });
        continue;
      }
      const { setters, unread } = settersOf(route, byName, context);
      const against = [...base, ...behind.map((one) => one.location)];
      if (unread !== null) {
        result.unknowns.push({
          message: `not checked: ${head}: ${unread.reason}`,
          hint: unread.hint,
          location: unread.location ?? param.location,
          against,
        });
        continue;
      }
      if (param.unread !== null) {
        result.unknowns.push({
          message: `not checked: ${head}: ${param.unread.reason}`,
          hint: param.unread.hint,
          location: param.location,
          against,
        });
        continue;
      }
      let decided = false;
      for (const setter of setters) {
        if (setter.user.kind === "unread") {
          result.unknowns.push({
            message: `not checked: ${head}: ${setter.user.reason}`,
            hint: setter.user.hint,
            location: setter.user.location,
            against,
          });
          decided = true;
          break;
        }
        const verdicts = setter.user.members.map((member) => accepts(param, member));
        const failed = setter.user.members.find((_, index) => verdicts[index]?.kind === "no");
        if (failed !== undefined) {
          const nothing = failed.builtin === "null" || failed.builtin === "undefined";
          // Two types of one name: say where the one the guard sets is declared.
          const homonym = param.members.some(
            (one) => one.text === failed.text && one.id !== failed.id && failed.id !== null,
          );
          const where =
            homonym && failed.id !== null
              ? ` from \`${failed.id.slice(failed.id.lastIndexOf("/") + 1, failed.id.lastIndexOf("#"))}\``
              : "";
          result.problems.push({
            message: nothing
              ? `\`${paramText(param)}\` on \`${text}\` is not what its guard sets: \`${setter.label}\` can return \`${failed.text}\``
              : `\`${paramText(param)}\` on \`${text}\` is not what its guard sets: \`${setter.label}\` returns \`${setter.user.text}\`${where}`,
            hint: nothing
              ? `type \`${param.name}\` as \`${param.declared} | ${failed.text}\`, or throw in \`${setter.label.replace(/\(\)$/, "")}\` when there is no user`
              : `type \`${param.name}\` as \`${setter.user.text}\`, or return \`${param.declared}\` from \`${setter.label.replace(/\(\)$/, "")}\``,
            location: param.location,
            related: [
              {
                location: setter.user.location,
                message: `\`${setter.label}\` returns \`${setter.user.text}\``,
              },
            ],
            against,
            stated: true,
          });
          decided = true;
          break;
        }
        if (verdicts.some((one) => one.kind === "unknown")) {
          result.unknowns.push({
            message: `not checked: ${head}: \`${param.declared}\` and \`${setter.user.text}\` differ in property types`,
            hint: `type \`${param.name}\` as \`${setter.user.text}\``,
            location: param.location,
            against,
          });
          decided = true;
          break;
        }
      }
      if (decided) continue;
      if (route.publicMark !== null && !param.any && !param.acceptsUndefined) {
        result.problems.push({
          message: `\`${paramText(param)}\` on \`${text}\` is not what its guard sets: the route is marked public, so \`${param.name}\` can be \`undefined\``,
          hint: `type it \`${param.declared} | undefined\``,
          location: param.location,
          related: [],
          against,
          stated: true,
        });
      }
    }
  }
  return result;
}

/**
 * Every read of the user in the project (off `@Req()`, or through a decorator): a strategy that
 * no route's guard names may still be what one of them reads, so it is listed as not checked
 * there rather than unused.
 */
export function userReadsIn(
  files: readonly FileModel[],
  routes: readonly RouteAuth[],
  strategy: string,
): { location: Location; reason: string }[] {
  const property = userPropertyOf(files);
  return routes.flatMap((route) =>
    userReadsOf(route.view.route.userReads, property).map((read) => ({
      location: read.location,
      reason: `whether \`${read.written}\` on \`${routeText(route.view)}\` is what \`${strategy}\` sets: no guard of a route names it`,
    })),
  );
}
