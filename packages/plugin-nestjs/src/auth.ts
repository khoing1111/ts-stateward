// Which guards authenticate each route, from the route model (received.ts) and the guards each
// file's model reads (read-guards.ts). Pure: `nestjs/convention/unauthenticated-route` reports from it, and
// `stateward routes` prints each route's guards.
import { factLineText } from "@stateward/core";
import type { Location } from "@stateward/core";
import type {
  AppGuard,
  AppModel,
  ClassKey,
  FileModel,
  GuardRef,
  KeyRead,
  MetaKey,
  MetaMark,
  ModuleModel,
} from "./model.js";
import { userMiddleware, userPropertyOf, userReadsOf } from "./request-user.js";
import type { Problem, RouteView, Unknown } from "./received.js";

/** A guard as it applies to one route, with where it was put. */
export type AppliedGuard = { guard: GuardRef; level: "global" | "controller" | "method" };

/** A global guard whose apps are not known for a route: why, and what to write instead. */
export type UndecidedGuard = { guard: GuardRef; reason: string; hint: string };

export type RouteAuth = {
  view: RouteView;
  guards: AppliedGuard[];
  /** `APP_GUARD` providers that may or may not guard the route: the module graph is not read. */
  undecided: UndecidedGuard[];
  /**
   * The guards that set the request user for the route: Passport's, and the project's own guards
   * and package guards stated to authenticate. The current-user checks read this.
   */
  authenticating: AppliedGuard[];
  /** The guards the project states as authenticating: the only ones the rule counts. */
  stated: AppliedGuard[];
  /**
   * The public mark the route carries, as written, under a key a guard that sets the user lets the
   * request through on; null when none. The current-user checks and `stateward routes` read it.
   */
  publicMark: string | null;
  /** The same, for the stated guards only: the one the rule counts. */
  statedPublicMark: string | null;
  /** A mark under a key a stated guard lets through, whose value is not read; null when none. */
  unreadPublicMark: string | null;
};

export type AuthResult = {
  routes: RouteAuth[];
  problems: Problem[];
  unknowns: Unknown[];
  /** The project states at least one authenticating guard: only then does the rule read it. */
  states: boolean;
};

/**
 * Whether the project states that the guard authenticates: a class of the project with
 * `__authenticates`, or a guard of a package with `authenticates: true` in the config's `facts`.
 * Nothing else counts: not the guard's name, its strategy, or its code.
 */
export function authenticates(guard: GuardRef): boolean {
  return guard.kind === "class" && guard.authenticates === "marked";
}

/** Whether Nest sets the request user for the guard: Passport's guards, and those stated to authenticate. */
export function setsUser(guard: GuardRef): boolean {
  switch (guard.kind) {
    case "passport":
      return true;
    case "class":
      return guard.authenticates !== "no";
    case "package":
    case "unread":
      return false;
    default: {
      const unreachable: never = guard;
      return unreachable;
    }
  }
}

function sameGuard(a: GuardRef, b: GuardRef): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function nameOf(guard: GuardRef): string {
  return guard.kind === "class" || guard.kind === "package" ? guard.name : guard.written;
}

/** The text a route is named by in a message: `DELETE /users/:id`. */
export function routeText(view: RouteView): string {
  return `${view.route.method} ${view.path ?? `${view.controller.name}.${view.route.handler}`}`;
}

function keyOf(location: Location): string {
  return `${location.file}:${String(location.start)}`;
}

/** How a stated guard is written where the fix names it: a class of the project by its name. */
function statedText(guard: GuardRef): string {
  return guard.kind === "class" && guard.package === null ? guard.name : guard.written;
}

/** The fix that names a guard the project states and its public decorator. */
function addGuardFix(
  files: readonly FileModel[],
  guards: readonly GuardRef[],
  marks: readonly MetaMark[],
): string {
  const stated = guards.find(authenticates);
  const marked = files.flatMap((file) => file.markedGuards)[0];
  const guardText =
    stated !== undefined ? statedText(stated) : (marked?.name ?? "the authentication guard");
  const [mark] = marks;
  return mark === undefined
    ? `add \`@UseGuards(${guardText})\``
    : `add \`@UseGuards(${guardText})\`, or mark it public: \`${mark.written}\``;
}

/**
 * Whether two keys are the same metadata key: the same value or declaration, or the same constant
 * of a package, by its package and exported name.
 */
export function sameKey(a: MetaKey, b: MetaKey): boolean {
  const other = b.exported;
  return (
    a.id === b.id ||
    (a.exported !== undefined &&
      a.exported.package === other?.package &&
      a.exported.name === other.name)
  );
}

/** Whether `mark` is read by `reads` at the level it is written at. */
export function readsAt(
  reads: readonly KeyRead[],
  mark: MetaMark,
  level: "handler" | "class",
): boolean {
  return reads.some((read) => sameKey(read.key, mark.key) && read[level]);
}

/** Yes, no, or not known: whether an app serves a route, or loads a module. */
type Answer = { kind: "yes" } | { kind: "no" } | { kind: "unread"; reason: string; hint: string };

/** The project's apps, its modules by key, and the `APP_GUARD` providers. */
type Graph = {
  apps: readonly AppModel[];
  modules: ReadonlyMap<ClassKey, ModuleModel>;
  appGuards: readonly AppGuard[];
  /** The modules each app loads, from its root module through `imports`. */
  loads: ReadonlyMap<AppModel, Loaded>;
};

/** The modules an app loads, and the first reason the list may be incomplete. */
type Loaded = { modules: ReadonlySet<ClassKey>; unread: { reason: string; hint: string } | null };

function graphOf(files: readonly FileModel[]): Graph {
  const modules = new Map(files.flatMap((file) => file.modules).map((one) => [one.key, one]));
  const apps = files.flatMap((file) => file.apps);
  const loads = new Map(apps.map((app) => [app, loadedBy(app, modules)]));
  return { apps, modules, appGuards: files.flatMap((file) => file.appGuards), loads };
}

/** The modules `NestFactory.create(AppModule)` loads: `AppModule` and what it imports, in turn. */
function loadedBy(app: AppModel, modules: ReadonlyMap<ClassKey, ModuleModel>): Loaded {
  if (app.root === null) {
    return {
      modules: new Set(),
      unread: {
        reason: `the module \`NestFactory.create\` is given in \`${app.fileName}\` is not read`,
        hint: "pass the root module class to `NestFactory.create` by name",
      },
    };
  }
  const seen = new Set<ClassKey>();
  let unread: Loaded["unread"] = null;
  const queue: ClassKey[] = [app.root];
  for (let key = queue.shift(); key !== undefined; key = queue.shift()) {
    if (seen.has(key)) continue;
    seen.add(key);
    const module = modules.get(key);
    if (module === undefined) continue;
    if (module.imports === null) {
      unread ??= {
        reason: `the \`imports\` of \`${module.name}\` are not read`,
        hint: "list the imported modules by name in `imports`",
      };
      continue;
    }
    const [dynamic] = module.imports.dynamic;
    if (dynamic !== undefined) {
      unread ??= {
        reason: `the module \`${dynamic}\` returns in \`${module.name}\` is not read`,
        hint: "list the module's controllers and imports in its own `@Module`, and import it by name",
      };
    }
    queue.push(...module.imports.keys);
  }
  return { modules: seen, unread };
}

/** Whether an app serves a route: whether it loads a module that declares the route's controller. */
function serves(graph: Graph, app: AppModel, controller: ClassKey): Answer {
  const loaded = graph.loads.get(app);
  if (loaded === undefined) return { kind: "no" };
  let unread = loaded.unread;
  for (const key of loaded.modules) {
    const module = graph.modules.get(key);
    if (module === undefined) continue;
    if (module.controllers === null) {
      unread ??= {
        reason: `the \`controllers\` of \`${module.name}\` are not read`,
        hint: "list the controllers by name in `controllers`",
      };
      continue;
    }
    if (module.controllers.includes(controller)) return { kind: "yes" };
  }
  return unread === null ? { kind: "no" } : { kind: "unread", ...unread };
}

/** Whether an app loads the module an `APP_GUARD` provider is listed in. */
function guardsApp(graph: Graph, app: AppModel, provider: AppGuard): Answer {
  if (provider.module === null) {
    return {
      kind: "unread",
      reason: "the provider is not written in a `@Module` decorator",
      hint: "list the provider in the `providers` of its module's `@Module`",
    };
  }
  const loaded = graph.loads.get(app);
  if (loaded?.modules.has(provider.module) === true) return { kind: "yes" };
  if (loaded === undefined || loaded.unread === null) return { kind: "no" };
  return { kind: "unread", ...loaded.unread };
}

/**
 * The global guards of a route. A guard of `useGlobalGuards` guards its app's routes, and an
 * `APP_GUARD` provider the routes of the apps that load its module. A guard counts for a route
 * only when it guards every app that may serve it: the result does not depend on the order of the
 * apps. One whose answer depends on a part of the graph that is not read is undecided.
 */
function globalGuardsOf(
  graph: Graph,
  view: RouteView,
): { guards: GuardRef[]; undecided: UndecidedGuard[] } {
  const serving = graph.apps.flatMap((app) => {
    const answer = serves(graph, app, view.controller.key);
    return answer.kind === "no" ? [] : [{ app, answer }];
  });
  const guards: GuardRef[] = [];
  const undecided: UndecidedGuard[] = [];
  const [first, ...others] = serving;
  if (first !== undefined) {
    for (const guard of first.app.guards) {
      if (others.every(({ app }) => app.guards.some((other) => sameGuard(other, guard)))) {
        guards.push(guard);
      }
    }
  }
  for (const provider of graph.appGuards) {
    if (graph.apps.length === 0) {
      undecided.push({
        guard: provider.guard,
        reason: "no `NestFactory.create` call in the project serves HTTP",
        hint: "run stateward on the project that calls `NestFactory.create`",
      });
      continue;
    }
    const answers = serving.map(({ app, answer }) => ({
      served: answer,
      guarded: guardsApp(graph, app, provider),
    }));
    // An app that serves the route without the guard: the route is open there.
    if (answers.some((one) => one.served.kind === "yes" && one.guarded.kind === "no")) continue;
    if (answers.length > 0 && answers.every((one) => one.guarded.kind === "yes")) {
      guards.push(provider.guard);
      continue;
    }
    const open = answers
      .flatMap((one) => [one.guarded, one.served])
      .find((one) => one.kind === "unread");
    if (open?.kind === "unread") {
      undecided.push({ guard: provider.guard, reason: open.reason, hint: open.hint });
    }
  }
  return { guards, undecided };
}

/** Every route's guards, and what `nestjs/convention/unauthenticated-route` reports. */
export function authOf(files: readonly FileModel[], views: readonly RouteView[]): AuthResult {
  const all: GuardRef[] = [
    ...files.flatMap((file) => file.apps.flatMap((app) => app.guards)),
    ...files.flatMap((file) => file.appGuards.map((one) => one.guard)),
    ...views.flatMap((view) => [...view.controller.guards, ...view.route.guards]),
  ];
  const known = all.filter(authenticates);
  // A public mark is a key a guard lets the request through on; every other key a guard reads is
  // `guard-ignores-class-decorator`'s. The rule counts only the keys stated guards let through.
  const letsThrough = (guards: readonly GuardRef[]): ((mark: MetaMark) => boolean) => {
    const reads = guards.flatMap((guard) =>
      guard.kind === "class" ? guard.reads.filter((read) => read.lets) : [],
    );
    return (mark) => reads.some((read) => sameKey(read.key, mark.key));
  };
  // A mark makes a route public only when it sets `true`: `SetMetadata(IS_PUBLIC, false)` does not.
  const publicKey = letsThrough(known);
  const isPublicKey = (mark: MetaMark): boolean => mark.value === "true" && publicKey(mark);
  const publicForUser = letsThrough(all.filter(setsUser));
  const isPublicForUser = (mark: MetaMark): boolean => mark.value === "true" && publicForUser(mark);
  const publicMarks = views
    .flatMap((view) => [...view.route.marks, ...view.controller.marks])
    .filter(isPublicKey);
  const graph = graphOf(files);
  const routes = views.map((view): RouteAuth => {
    const global = globalGuardsOf(graph, view);
    const guards: AppliedGuard[] = [
      ...global.guards.map((guard) => ({ guard, level: "global" as const })),
      ...view.controller.guards.map((guard) => ({ guard, level: "controller" as const })),
      ...view.route.guards.map((guard) => ({ guard, level: "method" as const })),
    ];
    const marks = [...view.route.marks, ...view.controller.marks];
    return {
      view,
      guards,
      undecided: global.undecided,
      authenticating: guards.filter((one) => setsUser(one.guard)),
      stated: guards.filter((one) => authenticates(one.guard)),
      publicMark: marks.find(isPublicForUser)?.written ?? null,
      statedPublicMark: marks.find(isPublicKey)?.written ?? null,
      unreadPublicMark:
        marks.find((mark) => mark.value === "unread" && publicKey(mark))?.written ?? null,
    };
  });
  // The project states a guard when one is applied that its `facts` or `__authenticates` say
  // authenticates, or a class of it carries the marker. With nothing stated the rule says nothing.
  const states = known.length > 0 || files.some((file) => file.markedGuards.length > 0);
  const result: AuthResult = { routes, problems: [], unknowns: [], states };
  if (views.length === 0 || !states) return result;
  const ignored = new Set<string>();
  const unchecked = new Set<string>();
  for (const route of routes) {
    const { view } = route;
    if (route.stated.length === 0) {
      reportUncovered(files, route, all, publicMarks, unchecked, result);
      continue;
    }
    for (const applied of route.stated) {
      const { guard } = applied;
      if (guard.kind !== "class") continue;
      for (const mark of view.controller.marks) {
        if (!isPublicKey(mark) || view.route.marks.some((one) => one.key.id === mark.key.id))
          continue;
        const reads = guard.reads.filter((read) => sameKey(read.key, mark.key));
        if (reads.length === 0 || readsAt(reads, mark, "class")) continue;
        const key = `${keyOf(mark.location)}|${guard.name}`;
        if (ignored.has(key)) continue;
        ignored.add(key);
        const read = reads[0];
        result.problems.push({
          message: `\`${mark.written}\` on \`${view.controller.name}\` is ignored: \`${guard.name}\` reads it with \`get\` on the handler only`,
          hint: `use \`reflector.getAllAndOverride(${read?.key.text ?? "key"}, [context.getHandler(), context.getClass()])\``,
          location: mark.location,
          related: [{ location: guard.location, message: `\`${guard.name}\` is declared here` }],
          // Against the guard's `guard-sets-user` when it states it: its public check misses the mark.
          ...(guard.authenticates === "marked"
            ? { against: [guard.location], stated: true as const }
            : {}),
        });
      }
    }
  }
  return result;
}

/** A guard from a package, or `AuthGuard(…)`: the project has not stated whether it authenticates. */
type UnstatedGuard = Extract<GuardRef, { kind: "package" | "passport" }>;

function isUnstated(guard: GuardRef): guard is UnstatedGuard {
  return guard.kind === "package" || guard.kind === "passport";
}

/** The name a guard of a package is stated by in `facts`: `JwtGuard`, `AuthGuard`. */
function unstatedName(guard: UnstatedGuard): string {
  return guard.kind === "package" ? guard.name : "AuthGuard";
}

/** The package that declares an unstated guard. */
function unstatedPackage(guard: UnstatedGuard): string {
  return guard.kind === "package" ? guard.package : "@nestjs/passport";
}

/**
 * A route no stated guard covers. A guard of a package whose `authenticates` the project has not
 * stated is "not checked" once per guard, not once per route; a guard in a form that is not read
 * is "not checked" for its route. Otherwise the route is reported unless it is marked public.
 */
function reportUncovered(
  files: readonly FileModel[],
  route: RouteAuth,
  all: readonly GuardRef[],
  publicMarks: readonly MetaMark[],
  unchecked: Set<string>,
  result: AuthResult,
): void {
  const { view } = route;
  const text = routeText(view);
  let notChecked = false;
  for (const { guard } of route.guards) {
    if (!isUnstated(guard)) continue;
    notChecked = true;
    const id = `${unstatedPackage(guard)}:${unstatedName(guard)}`;
    if (unchecked.has(id)) continue;
    unchecked.add(id);
    result.unknowns.push(unstatedGuardUnknown(guard));
  }
  for (const { guard, reason, hint } of route.undecided) {
    notChecked = true;
    const id = `${keyOf(guard.location)}|${reason}`;
    if (unchecked.has(id)) continue;
    unchecked.add(id);
    result.unknowns.push({
      message: `not checked: which routes the \`APP_GUARD\` provider \`${nameOf(guard)}\` guards: ${reason}`,
      hint,
      location: guard.location,
    });
  }
  const unread = unreadGuardUnknown(route);
  if (unread !== undefined) {
    notChecked = true;
    result.unknowns.push(unread);
  }
  // A guard whose effect is not stated may be the authentication: the route is not checked.
  if (notChecked) return;
  if (route.statedPublicMark === null && route.unreadPublicMark !== null) {
    result.unknowns.push({
      message: `not checked: whether \`${route.unreadPublicMark}\` marks \`${text}\` public: the value it sets is not read`,
      hint: "give the decorator the literal `true` as the value it sets",
      location: view.route.location,
    });
    return;
  }
  if (route.statedPublicMark === null) {
    result.problems.push({
      message: `\`${text}\` has no guard stated as authenticating and is not marked public`,
      hint: addGuardFix(files, all, publicMarks),
      location: view.route.location,
      related: [],
    });
  }
  // `undefined` is certain only where the route has no guard at all.
  if (route.guards.length === 0) userProblems(files, view, text, result);
}

/** The `facts` line hint for a guard of a package: say whether it authenticates. */
function packageGuardHint(guard: UnstatedGuard): string {
  const { key } = guard;
  if (key.kind === "unnamed") {
    return `\`${key.name}\` cannot be named in \`facts\` (${key.reason}): register a guard of the project that authenticates, or import \`${unstatedName(guard)}\` from a module that exports it`;
  }
  return `state whether \`${unstatedName(guard)}\` authenticates in the config: \`${factLineText(key, "{ authenticates: true }")}\` (\`false\` when it does not)`;
}

/** A guard of a package that the project has not stated: whether it authenticates is not checked. */
function unstatedGuardUnknown(guard: UnstatedGuard): AuthResult["unknowns"][number] {
  const name = unstatedName(guard);
  if (guard.withheld !== null) {
    return {
      message: `not checked: whether \`${name}\` authenticates: ${guard.withheld.reason}`,
      hint: guard.withheld.hint,
      location: guard.location,
    };
  }
  return {
    message: `not checked: whether \`${name}\` authenticates: it is declared in \`${unstatedPackage(guard)}\`, and no \`facts\` line says so`,
    hint: packageGuardHint(guard),
    location: guard.location,
  };
}

/** A route with a guard in a form that is not read: whether it authenticates. */
function unreadGuardUnknown(route: RouteAuth): AuthResult["unknowns"][number] | undefined {
  const applied = route.guards.find((one) => one.guard.kind === "unread");
  const guard = applied?.guard;
  if (guard?.kind !== "unread") return undefined;
  const text = routeText(route.view);
  return {
    message: `not checked: whether \`${nameOf(guard)}\` authenticates \`${text}\`: ${guard.reason ?? "it is not a guard class or `AuthGuard(…)`"}`,
    hint:
      guard.reason !== null
        ? "state the guard nearer to the route: fewer base classes or decorators between them"
        : applied?.level === "global"
          ? "pass the guard class, or `AuthGuard(…)`, by name to `useGlobalGuards` or an `APP_GUARD` provider"
          : "pass the guard class, or `AuthGuard(…)`, to `@UseGuards` by name",
    location: route.view.route.location,
  };
}

/**
 * The request user read on a route no authentication guard covers: `undefined`, unless a
 * middleware of the project sets it, whose routes (`consumer.apply(…).forRoutes(…)`) are not read.
 */
function userProblems(
  files: readonly FileModel[],
  view: RouteView,
  text: string,
  result: AuthResult,
): void {
  const property = userPropertyOf(files);
  const [middleware] = userMiddleware(files, property);
  for (const read of userReadsOf(view.route.userReads, property)) {
    if (property.kind === "unread") {
      result.unknowns.push({
        message: `not checked: whether \`${read.written}\` is set on \`${text}\`: ${property.reason}`,
        hint: property.hint,
        location: read.location,
      });
      continue;
    }
    if (middleware !== undefined) {
      result.unknowns.push({
        message: `not checked: whether \`${read.written}\` is set on \`${text}\`: the middleware \`${middleware.name}\` sets it, on routes stateward does not read`,
        hint: "add the authentication guard to the route, or set the user in the guard",
        location: read.location,
      });
      continue;
    }
    result.problems.push({
      message: `\`${read.written}\` is always \`undefined\` on \`${text}\`: no authentication guard or middleware sets it`,
      hint: "add the authentication guard",
      location: read.location,
      related: [],
    });
  }
}

/** A route's guards for `stateward routes`: `JwtAuthGuard (global, authenticates)`. */
export function guardsText(route: RouteAuth): string {
  const parts = route.guards.map((one) => {
    const notes = [one.level, ...(authenticates(one.guard) ? ["authenticates"] : [])];
    return `${nameOf(one.guard)} (${notes.join(", ")})`;
  });
  const undecided = route.undecided.map(
    (one) => `${nameOf(one.guard)} (global, not checked: ${one.reason})`,
  );
  const all = [...parts, ...undecided];
  const text = all.length === 0 ? "none" : all.join(", ");
  return route.publicMark === null ? text : `${text}; public: ${route.publicMark}`;
}

/**
 * `guard-sets-user`: each guard class marked as authenticating returns `true` only after setting
 * `request.user` (or a public check lets the request through); every finding is against it.
 */
export function guardProofFindings(files: readonly FileModel[]): {
  problems: Problem[];
  unknowns: Unknown[];
} {
  const problems: Problem[] = [];
  const unknowns: Unknown[] = [];
  const property = userPropertyOf(files);
  for (const guard of files.flatMap((file) => file.markedGuards)) {
    if (property.kind === "unread") {
      unknowns.push({
        message: `not checked: whether \`${guard.name}\` sets the request user first: ${property.reason}`,
        hint: property.hint,
        location: guard.location,
        against: [guard.location],
      });
      continue;
    }
    const key = property.key;
    const proof = guard.proofs.find((one) => one.key === key)?.proof;
    if (proof === undefined) {
      unknowns.push({
        message: `not checked: whether \`${guard.name}\` sets \`request.${key}\` first: it never assigns it`,
        hint: `set \`request.${key}\` in \`canActivate\` before \`return true\``,
        location: guard.location,
        against: [guard.location],
      });
    } else if (proof.kind === "broken") {
      problems.push({
        message: `\`${guard.name}\` lets a request through without setting \`request.${key}\`: \`${proof.written}\``,
        hint: `set \`request.${key}\` before \`return true\`, or return \`false\``,
        location: proof.location,
        related: [
          {
            location: guard.location,
            message: `\`${guard.name}\` is marked as authenticating here`,
          },
        ],
        against: [guard.location],
        stated: true,
      });
    } else if (proof.kind === "unread") {
      unknowns.push({
        message: `not checked: whether \`${guard.name}\` sets \`request.${key}\` first: ${proof.reason}`,
        hint: proof.hint,
        location: proof.location,
        against: [guard.location],
      });
    }
  }
  return { problems, unknowns };
}
