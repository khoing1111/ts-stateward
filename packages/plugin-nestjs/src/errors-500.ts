// Which errors reach a route with no HTTP status (`nestjs/error-becomes-500`), from the route
// model, the filters each file's summary reads (read-errors.ts) and the errors pack's analysis of
// what each function throws (`errors/throws`). Pure, so the rule's results can be cached.
import { factLineText, neededSides } from "@stateward/core";
import type { FactNeed, Location, UnnamedFact } from "@stateward/core";
import { decidingFacts } from "@stateward/plugin-errors";
import type {
  ClassInfo,
  FunctionThrows,
  ThrowOrigin,
  ThrowsAnalysis,
  ThrowsUnknown,
  UnknownFact,
} from "@stateward/plugin-errors";
import { routeText } from "./auth.js";
import { projectOf } from "./project.js";
import { HTTP_ERRORS_PACKAGE as HTTP_ERRORS_NAME } from "./facts.js";
import type { ErrorStatusRule } from "./facts.js";
import type {
  ErrorRoutesFile,
  ErrorStatus,
  FilterRead,
  HttpErrorsStatus,
  HandlerRead,
  ThrowPlace,
} from "./read-errors.js";
import type { FileModel } from "./model.js";
import type { Problem, RouteView } from "./received.js";

/** Nest's base class for errors with a status: its default filter answers with that status. */
const HTTP_EXCEPTION = "package:@nestjs/common#HttpException";
/** Errors of the `http-errors` package, whose status Nest's default filter sends (`HTTP_ERRORS`). */
const HTTP_ERRORS_PACKAGE = `package:${HTTP_ERRORS_NAME}#`;
const PLATFORM_ERROR = "builtin:Error";

/**
 * The platform's own errors other than `Error` that a call into the platform raises (a
 * `RangeError` from `toFixed`, a `TypeError` from `new URL`) come from its checks of arguments: a
 * bug or a bad setting, for which 500 is the answer, not an expected error to give a status. The
 * errors pack lists them for any such call, a valid argument too, so they are left out. One the
 * project throws itself (`throw new TypeError(…)`), or one a package's `facts` line states, is
 * kept.
 */
function isPlatformCheck(id: string, origin: ThrowOrigin | undefined): boolean {
  return (
    id.startsWith("builtin:") &&
    id !== PLATFORM_ERROR &&
    origin?.kind === "call" &&
    origin.platform === true
  );
}
/** The reasons a "not checked" finding lists, at most. */
const MAX_REASONS = 3;
/** A headline's characters, its quoted names left out (the message standard, CM1). */
const MAX_HEADLINE_CHARACTERS = 100;

type Unknown = {
  message: string;
  hint: string;
  location: Location;
  /** The `facts` lines that would decide it (`Finding.needs`). */
  needs?: readonly FactNeed[];
  /** The package calls that decide it and that no `facts` key can name (`Finding.unnamed`). */
  unnamed?: readonly UnnamedFact[];
};

/**
 * A route judged on what is known, leaving out package calls whose errors no `facts` line states
 * (`ProjectContext.unstated`): the lines that would state them, and the calls no key can name.
 */
export type UnstatedRoute = {
  location: Location;
  needs?: readonly FactNeed[];
  unnamed?: readonly UnnamedFact[];
};

export type Found = { problems: Problem[]; unknowns: Unknown[]; unstated: UnstatedRoute[] };

/**
 * What a package call no `facts` line states does to a route: by default the route is judged on
 * what is known and the call is counted in one line for the run (`summary`); `not-checked` makes
 * the route "not checked", as before R132.
 */
export type UnstatedCalls = "summary" | "not-checked";

/** Whether a reason is a package call whose errors no `facts` line states, named or not. */
function isUnstated(reason: Reason): boolean {
  return reason.fact?.kind === "unstated" || reason.fact?.kind === "unnamed";
}

/**
 * Why part of a route is not checked, and what makes it checkable; `fact`, what decides a call the
 * errors pack cannot follow (the `facts` line it needs, or why no key names it).
 */
export type Reason = { text: string; hint: string; fact?: UnknownFact };

/** The `facts` lines that decide a route's reasons, once per call, and the calls no key names. */
export function needsOf(reasons: readonly Reason[]): {
  needs?: readonly FactNeed[];
  unnamed?: readonly UnnamedFact[];
} {
  return decidingFacts(reasons);
}

export const HINTS = {
  unknown:
    "state what the call throws: `@throws {ErrorClass}` on a function of the project, or `facts` in the config for a package",
  possible:
    "catch the error with an `instanceof` test, so stateward can tell whether it is handled",
  open: "make the error class extend a class stateward can follow by name",
  filter: "pass error classes to the filter's `@Catch(…)` and register the filter by its class",
  maps: "check that the interceptor maps each error to an `HttpException` or rethrows it",
  route: "declare the route with `@Get`, `@Post` or another route decorator of `@nestjs/common`",
  handler: "give the handler a name stateward can resolve, so the errors pack follows it",
  untyped:
    "import the module with `import … from`, so its types load and the call can be named in `facts`",
} as const;

export function keyOf(file: string, at: number): string {
  return `${file}:${String(at)}`;
}

/**
 * What one class is, for a route: has a status, has none, its parents are not known, or it has a
 * `statusCode` field that NestJS sends as the status only on some versions, and the project's
 * version is not known.
 */
type Status =
  | { kind: "status" }
  | { kind: "none"; ancestors: string[] }
  | { kind: "open"; id: string; name: string }
  | { kind: "version"; reason: string; hint: string };

export function nameOf(classes: Readonly<Record<string, ClassInfo>>, id: string): string {
  return classes[id]?.name ?? id.slice(id.lastIndexOf("#") + 1);
}

/** What a project class with a `statusCode` field gets, by the rule of the NestJS version. */
function fieldRule(rule: ErrorStatusRule): "status" | "none" | "unread" {
  switch (rule) {
    case "status-field":
      return "status";
    case "none":
      return "none";
    case "http-errors-shape":
      return "unread";
    default: {
      const unreachable: never = rule;
      return unreachable;
    }
  }
}

function statusOf(
  classes: Readonly<Record<string, ClassInfo>>,
  id: string,
  rule: ErrorStatus,
  httpErrors: HttpErrorsStatus,
): Status {
  const ancestors: string[] = [];
  const fields = new Set<string>();
  // A class that (wrongly) extends itself stops at the first id seen again.
  for (let at: string | null = id; at !== null && !ancestors.includes(at);) {
    if (at === HTTP_EXCEPTION) return { kind: "status" };
    if (at.startsWith(HTTP_ERRORS_PACKAGE)) {
      if (httpErrors.kind === "unread") {
        return {
          kind: "version",
          reason: `\`${nameOf(classes, at)}\` of \`http-errors\` has its status on NestJS 8 to 12; the version is not known`,
          hint: httpErrors.hint,
        };
      }
      if (httpErrors.value) return { kind: "status" };
    }
    ancestors.push(at);
    const info: ClassInfo | undefined = classes[at];
    if (info === undefined || info.open) return { kind: "open", id: at, name: nameOf(classes, at) };
    for (const field of info.fields) fields.add(field);
    at = info.parent;
  }
  if (fields.has("statusCode")) {
    if (rule.kind === "unread") {
      return {
        kind: "version",
        reason: `\`${nameOf(classes, id)}\`'s \`statusCode\` is its status on NestJS 8 to 11; the version is not known`,
        hint: rule.hint,
      };
    }
    const decided = fieldRule(rule.value);
    if (decided === "status") return { kind: "status" };
    if (decided === "unread") {
      return {
        kind: "version",
        reason: `on NestJS 12, the docs do not say whether \`${nameOf(classes, id)}\`'s \`statusCode\` is its status`,
        hint: "extend `HttpException`, or throw an error of `http-errors`",
      };
    }
  }
  return { kind: "none", ancestors };
}

export type Thrown = { certain: boolean; origin: ThrowOrigin | undefined };

/** The classes a call of the function throws or rejects with, merged: certain when either side is. */
export function thrownBy(fn: FunctionThrows): Map<string, Thrown> {
  const merged = new Map<string, Thrown>();
  for (const one of [...fn.throws.classes, ...fn.rejects.classes]) {
    const known = merged.get(one.id);
    merged.set(one.id, {
      certain: (known?.certain ?? false) || one.certain,
      origin: known?.origin ?? one.origin,
    });
  }
  return merged;
}

/** Where in the handler a class comes from: a direct `throw`, or the first call that can throw it. */
export function placeOf(
  places: readonly ThrowPlace[],
  id: string,
  functions: Readonly<Record<string, FunctionThrows>>,
): ThrowPlace | undefined {
  return places.find((place) => {
    if (place.kind === "throw") return place.id === id;
    const fn = functions[place.id];
    return fn !== undefined && thrownBy(fn).has(id);
  });
}

/** A package's class: the project cannot change what it extends, only catch it. */
function isPackageClass(id: string): boolean {
  return id.startsWith("package:");
}

/**
 * How to make a class's parents known: a class of the project extends one stateward follows; a
 * package's class gets a `facts` line that says what it extends, for the version that runs, under
 * the key `factKeyOf` gives from its declaration. The line names the parent its declaration
 * writes, when there is one. With no declaration, or a key that cannot name it, there is no line,
 * and the hint says why.
 */
export function openHint(id: string, name: string, info: ClassInfo | undefined): string {
  if (!isPackageClass(id)) return HINTS.open;
  const key = info?.key;
  if (key === undefined) {
    return `\`${name}\` has no declaration in its package's types, so no \`facts\` line can name it: catch it and throw a class stateward follows`;
  }
  if (key.kind === "unnamed") {
    return `\`${name}\` cannot be named in \`facts\` (${key.reason}): catch it and throw a class stateward follows`;
  }
  const parent = info?.declared;
  const line = `\`${factLineText(key, `{ extends: ${JSON.stringify(parent ?? "Error")} }`)}\``;
  return parent === undefined
    ? `state what \`${name}\` extends in the config: ${line}, with its parent class in place of \`Error\``
    : `state what \`${name}\` extends in the config: ${line}`;
}

/** Whether `inner` lies within `outer`: the `new X()` of a `throw new X()`. */
function within(inner: Location, outer: Location): boolean {
  return inner.file === outer.file && inner.start >= outer.start && inner.end <= outer.end;
}

function problemOf(
  view: RouteView,
  name: string,
  id: string,
  place: ThrowPlace | undefined,
  origin: ThrowOrigin | undefined,
): Problem {
  const route = routeText(view);
  const handler = `${view.route.handler}()`;
  const source =
    place === undefined
      ? ""
      : place.kind === "call"
        ? `, thrown by \`${place.text}\`,`
        : `, thrown in \`${handler}\`,`;
  const instead = isPackageClass(id)
    ? "catch it and throw an `HttpException` subclass"
    : "throw an `HttpException` subclass instead";
  // `@Catch(Error)` would also catch every `HttpException`: only the first fix holds for `Error`.
  const filter =
    id === PLATFORM_ERROR
      ? ""
      : `, or add an exception filter with \`@Catch(${name})\` that maps it to a status`;
  const related: Problem["related"] = [];
  if (place !== undefined) {
    related.push({
      location: place.location,
      message:
        place.kind === "call"
          ? `\`${place.text}\` can throw \`${name}\``
          : `\`${name}\` is thrown here`,
    });
  }
  if (origin !== undefined && (place === undefined || !within(origin.location, place.location))) {
    related.push({
      location: origin.location,
      message:
        origin.kind === "throw"
          ? `\`${name}\` is thrown here`
          : origin.side === "rejects"
            ? `\`${origin.text}()\` rejects with \`${name}\``
            : `\`${origin.text}()\` throws \`${name}\``,
    });
  }
  return {
    message: `\`${name}\`${source} reaches \`${route}\` with no HTTP status, so NestJS answers 500 Internal Server Error`,
    hint: `${instead} (for example \`UnprocessableEntityException\`)${filter}`,
    location: view.route.location,
    related,
  };
}

/** The characters of a text without its quoted names, as the message standard counts them. */
export function characters(text: string): number {
  return text.replace(/`[^`]*`/g, "").length;
}

/** One "not checked" per route: the reasons that fit the headline, then how many more. */
function unknownOf(view: RouteView, reasons: readonly Reason[]): Unknown | undefined {
  const [first] = reasons;
  if (first === undefined) return undefined;
  const head = `not checked: whether \`${routeText(view)}\` answers 500: `;
  const shown: string[] = [];
  for (const [index, reason] of reasons.entries()) {
    if (index >= MAX_REASONS) break;
    const rest = reasons.length - index - 1;
    const candidate = [...shown, reason.text].join("; ");
    const tail = rest > 0 ? `, and ${String(rest)} more` : "";
    if (shown.length > 0 && characters(`${head}${candidate}${tail}`) > MAX_HEADLINE_CHARACTERS) {
      break;
    }
    shown.push(reason.text);
  }
  const more = reasons.length - shown.length;
  const tail = more > 0 ? `, and ${String(more)} more` : "";
  // A first reason that leaves no room for the count is shown alone; the others show once it is
  // resolved.
  const text = `${head}${shown.join("; ")}`;
  return {
    message: characters(`${text}${tail}`) > MAX_HEADLINE_CHARACTERS ? text : `${text}${tail}`,
    hint: first.hint,
    location: view.route.location,
    ...needsOf(reasons),
  };
}

/** Why a filter or an interceptor of the route keeps it from being checked. */
function lifecycleReason(entry: Exclude<FilterRead, { kind: "catches" }>): Reason {
  return entry.kind === "unread"
    ? { text: entry.reason, hint: entry.hint ?? HINTS.filter }
    : {
        text: `the interceptor \`${entry.name}\` calls \`catchError\`, which may map the error`,
        hint: HINTS.maps,
      };
}

/**
 * How to make a call the errors pack cannot follow checkable, by what decides it: the config's
 * `facts` line for a package call, for the version the project runs (`"@versions"`) when known;
 * for a call no key can name, why; for a callee typed `any`, an import that loads its types.
 */
export function packageCallHint(one: ThrowsUnknown): string {
  const fact = one.fact;
  switch (fact?.kind) {
    case undefined:
      return HINTS.unknown;
    case "unstated":
    case "withheld":
      return factsLineHint(fact.need);
    case "unnamed":
      return `\`${fact.unnamed.name}\` cannot be named in \`facts\` (${fact.unnamed.reason}): catch its errors where it is called, so the route can be checked`;
    case "untyped":
      return HINTS.untyped;
    default: {
      const unreachable: never = fact;
      return unreachable;
    }
  }
}

/** The config's `facts` line for a package's function, for the version that runs when known. */
function factsLineHint(need: FactNeed): string {
  const side = need.states.includes("throws") ? "throws" : "rejects";
  const verb = side === "rejects" ? "rejects with" : "throws";
  const known = need.version !== undefined ? ", for the version the project runs" : "";
  return `state what it ${verb} in the config${known}: \`${factLineText(need, `{ ${side}: ["ErrorClass"] }`)}\``;
}

/** `first` with the kinds `again` needs added, when both are the same call's `facts` line. */
function withSides(
  first: UnknownFact | undefined,
  again: UnknownFact | undefined,
): { fact?: UnknownFact } {
  if (first === undefined) return {};
  if ((first.kind !== "unstated" && first.kind !== "withheld") || again?.kind !== first.kind) {
    return { fact: first };
  }
  const states = neededSides([...first.need.states, ...again.need.states]);
  return { fact: { ...first, need: { ...first.need, states } } };
}

/**
 * What makes two unknown places one reason: the same code, the same reason and the same call.
 * The text alone is shortened, so two calls of a chain can share it; their `facts` lines differ.
 */
function reasonKey(one: ThrowsUnknown): string {
  const fact = one.fact;
  const call =
    fact === undefined || fact.kind === "untyped"
      ? ""
      : fact.kind === "unnamed"
        ? fact.unnamed.name
        : `${fact.need.module}\0${fact.need.name}`;
  return `${one.text}\0${one.reason}\0${call}`;
}

/**
 * The unknown places of a function's errors, once each: a call met again, on the other side or
 * at another place, adds the kind it needs to the first one's `facts` line.
 */
/**
 * The unknown places, each call once: a place inside another with the same code is the same call
 * met for a second reason (`throw new E()` with `const E = NotFoundException` is a thrown value of
 * unknown class at `new E()`, and a dynamic call at `E`), and only the first is kept.
 */
function onePerCall(places: readonly ThrowsUnknown[]): ThrowsUnknown[] {
  const kept: ThrowsUnknown[] = [];
  const within = (inner: ThrowsUnknown, outer: ThrowsUnknown): boolean =>
    inner.text === outer.text &&
    inner.location.file === outer.location.file &&
    outer.location.start <= inner.location.start &&
    inner.location.end <= outer.location.end;
  for (const one of places) {
    if (one.fact !== undefined) {
      kept.push(one);
      continue;
    }
    const twin = places.find(
      (other) =>
        other !== one && other.fact === undefined && within(one, other) && !within(other, one),
    );
    if (twin !== undefined) continue;
    if (kept.some((other) => other.fact === undefined && within(one, other))) continue;
    kept.push(one);
  }
  return kept;
}

export function unknownReasons(fn: FunctionThrows): Reason[] {
  const seen = new Map<string, number>();
  const reasons: Reason[] = [];
  for (const one of onePerCall([...fn.throws.unknown, ...fn.rejects.unknown])) {
    const key = reasonKey(one);
    const index = seen.get(key);
    const known = index === undefined ? undefined : reasons[index];
    if (index !== undefined && known !== undefined) {
      reasons[index] = { ...known, ...withSides(known.fact, one.fact) };
      continue;
    }
    seen.set(key, reasons.length);
    reasons.push({
      text: `\`${one.text}\` (${one.reason})`,
      hint: packageCallHint(one),
      ...(one.fact === undefined ? {} : { fact: one.fact }),
    });
  }
  if (fn.throws.more === true || fn.rejects.more === true) {
    reasons.push({ text: "more calls are not followed", hint: HINTS.unknown });
  }
  return reasons;
}

/** The findings of one route. */
function routeFindings(
  view: RouteView,
  errorStatus: ErrorStatus,
  httpErrors: HttpErrorsStatus,
  handler: HandlerRead,
  filters: readonly FilterRead[],
  analysis: ThrowsAnalysis,
  found: Found,
  unstatedCalls: UnstatedCalls,
): void {
  const read = filters.filter(
    (filter): filter is Extract<FilterRead, { kind: "catches" }> => filter.kind === "catches",
  );
  // A filter with `@Catch()` answers every error itself.
  if (read.some((filter) => filter.classes.length === 0)) return;
  const unread = filters.filter(
    (filter): filter is Exclude<FilterRead, { kind: "catches" }> => filter.kind !== "catches",
  );
  if (unread.length > 0) {
    const unknown = unknownOf(view, unread.map(lifecycleReason));
    if (unknown !== undefined) found.unknowns.push(unknown);
    return;
  }
  const fn = handler.id === null ? undefined : analysis.functions[handler.id];
  if (fn === undefined) {
    const unknown = unknownOf(view, [
      { text: `what \`${view.route.handler}()\` throws is not known`, hint: HINTS.handler },
    ]);
    if (unknown !== undefined) found.unknowns.push(unknown);
    return;
  }
  const caught = new Set(read.flatMap((filter) => filter.classes));
  const reasons: Reason[] = [];
  for (const [id, { certain, origin }] of thrownBy(fn)) {
    if (isPlatformCheck(id, origin)) continue;
    const status = statusOf(analysis.classes, id, errorStatus, httpErrors);
    if (status.kind === "status") continue;
    if (status.kind === "version") {
      reasons.push({ text: status.reason, hint: status.hint });
      continue;
    }
    if (status.kind === "open") {
      reasons.push({
        text: `what \`${status.name}\` extends is not known`,
        hint: openHint(status.id, status.name, analysis.classes[status.id]),
      });
      continue;
    }
    if (status.ancestors.some((one) => caught.has(one))) continue;
    const name = nameOf(analysis.classes, id);
    if (!certain) {
      reasons.push({ text: `\`${name}\` may already be caught`, hint: HINTS.possible });
      continue;
    }
    const place = placeOf(handler.places, id, analysis.functions);
    found.problems.push(problemOf(view, name, id, place, origin));
  }
  const calls = unknownReasons(fn);
  if (unstatedCalls === "summary") {
    // The route is judged on what is known: a package call no line states is counted apart.
    const unstated = calls.filter(isUnstated);
    if (unstated.length > 0) {
      found.unstated.push({ location: view.route.location, ...needsOf(unstated) });
    }
    reasons.push(...calls.filter((reason) => !isUnstated(reason)));
  } else {
    reasons.push(...calls);
  }
  const unknown = unknownOf(view, reasons);
  if (unknown !== undefined) found.unknowns.push(unknown);
}

/** Every route's errors that reach Nest's default filter without a status, and the routes not checked. */
export function errorFindings(
  summaries: ReadonlyMap<string, ErrorRoutesFile>,
  analysis: ThrowsAnalysis,
  unstatedCalls: UnstatedCalls = "summary",
): Found {
  const models = new Map<string, FileModel>();
  const handlers = new Map<string, HandlerRead>();
  const controllers = new Map<string, FilterRead[]>();
  const globals: FilterRead[] = [];
  const unread: Unknown[] = [];
  const statuses = new Map<string, { field: ErrorStatus; httpErrors: HttpErrorsStatus }>();
  for (const [file, summary] of [...summaries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (summary.model !== null) models.set(file, summary.model);
    globals.push(...summary.globalFilters);
    unread.push(...summary.unread);
    statuses.set(file, { field: summary.errorStatus, httpErrors: summary.httpErrors });
    for (const one of summary.handlers) handlers.set(keyOf(file, one.at), one);
    for (const one of summary.controllers) controllers.set(keyOf(file, one.at), one.filters);
  }
  const found: Found = { problems: [], unknowns: unread, unstated: [] };
  for (const view of projectOf(models).model.routes) {
    const handler = handlers.get(keyOf(view.route.location.file, view.route.location.start));
    if (handler === undefined) {
      // The route model has a route this rule's reading does not: never silent.
      const unknown = unknownOf(view, [
        { text: `the route \`${view.route.handler}()\` is not read`, hint: HINTS.route },
      ]);
      if (unknown !== undefined) found.unknowns.push(unknown);
      continue;
    }
    const controller =
      controllers.get(keyOf(view.controller.location.file, view.controller.location.start)) ?? [];
    const unreadFile: Extract<ErrorStatus, { kind: "unread" }> = {
      kind: "unread",
      reason: "the file of the route is not read",
      hint: "install `@nestjs/core`",
    };
    const status = statuses.get(view.route.location.file) ?? {
      field: unreadFile,
      httpErrors: unreadFile,
    };
    routeFindings(
      view,
      status.field,
      status.httpErrors,
      handler,
      [...globals, ...controller, ...handler.filters],
      analysis,
      found,
      unstatedCalls,
    );
  }
  return found;
}
