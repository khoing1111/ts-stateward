import { defineRule } from "@stateward/core";
import { authenticates, authOf, readsAt, routeText, sameKey } from "./auth.js";
import type { AppliedGuard, RouteAuth } from "./auth.js";
import type { GuardRef, KeyRead, MetaKey, MetaMark, PackageMark, UnreadMark } from "./model.js";
import { projectOf, reportAll } from "./project.js";
import { readFile } from "./read.js";
import type { Problem, Unknown } from "./received.js";

const EXPLAIN = `# nestjs/guard-ignores-class-decorator

A decorator that sets metadata on a controller class, where every guard that reads its key reads it only from the handler: the routes run as if the decorator were not there.

\`\`\`ts example-bad
import { CanActivate, Controller, ExecutionContext, Get, Injectable, Module, SetMetadata, UseGuards } from "@nestjs/common";
import { NestFactory, Reflector } from "@nestjs/core";

const PERMISSIONS = "permissions";
const HasPermissions = (...names: string[]) => SetMetadata(PERMISSIONS, names);

@Injectable()
class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const needed = this.reflector.get<string[]>(PERMISSIONS, context.getHandler());
    return needed === undefined || needed.length === 0;
  }
}

@Controller("issues")
@UseGuards(PermissionGuard)
@HasPermissions("issues:read")
export class IssuesController {
  @Get()
  list() {
    return [];
  }
}

@Module({ controllers: [IssuesController] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
\`\`\`

Read the class too, so a decorator on the controller applies to each of its routes:

\`\`\`ts example-good
import { CanActivate, Controller, ExecutionContext, Get, Injectable, Module, SetMetadata, UseGuards } from "@nestjs/common";
import { NestFactory, Reflector } from "@nestjs/core";

const PERMISSIONS = "permissions";
const HasPermissions = (...names: string[]) => SetMetadata(PERMISSIONS, names);

@Injectable()
class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const needed = this.reflector.getAllAndOverride<string[]>(PERMISSIONS, [
      context.getHandler(),
      context.getClass(),
    ]);
    return needed === undefined || needed.length === 0;
  }
}

@Controller("issues")
@UseGuards(PermissionGuard)
@HasPermissions("issues:read")
export class IssuesController {
  @Get()
  list() {
    return [];
  }
}

@Module({ controllers: [IssuesController] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
\`\`\`

## Why it matters

\`reflector.get(KEY, context.getHandler())\` reads the metadata of the route's method only. A decorator written on the controller sets the metadata of the class, so the guard does not see it: a permission check written once for a whole controller does not run, and nothing fails to compile.

It reads the metadata decorators of a controller and its project base classes: \`SetMetadata(key, …)\`, a decorator made with \`Reflector.createDecorator()\`, and a function of the project that returns \`SetMetadata(…)\`, through \`applyDecorators\`. A route counts when at least one of its guards reads the key and none reads it from the class (\`getClass()\`, or \`getAllAndOverride\` and \`getAllAndMerge\` with the class). A route that carries the same decorator on its method is not affected, and the finding lists only the affected routes. A public mark, a key an authentication guard lets the request through on (\`if (reflector.get(IS_PUBLIC, …)) return true\`), is reported by \`nestjs/convention/unauthenticated-route\` instead; every other key an authentication guard reads is this rule's.

It checks the guards the project owns: their code is read. A guard from a package is left out, since its code is not read and its types do not say which metadata it reads.

The rule is experimental: its findings have not yet been measured on enough real projects.

## When it says “not checked”

- a guard written in a form stateward does not read: pass the guard class by name, to \`@UseGuards\`, or to \`useGlobalGuards\` or an \`APP_GUARD\` provider for a global guard;
- a decorator that calls a function of a package (\`@HasPermissions("issues:read")\` from \`@acme/nest-kit\`), on a controller whose guards read a key from the handler only: stateward does not read the package's code, so which key it sets is not known. Read the class too in the guard;
- a decorator whose key is not a string literal or a constant (\`SetMetadata(\\\`perm:\${name}\\\`, …)\`, \`SetMetadata(keyOf(type), …)\`, or a parameter or a \`const\` inside a function), on a controller with a guard: the key may be any key. On NestJS 10.2.0 and later, the hint shows the same decorator made with \`Reflector.createDecorator()\`, which is its own key: \`reflector.get(HasPermissions, context.getHandler())\` reads it, and the rule matches the read to the decorator by its declaration, in the project or in a package.

## What it does not catch

- a guard from a package: its code is not read;
- metadata read by an interceptor, a pipe or the handler itself;
- a guard that reads the class in a method it calls on another object.

## Turn it on or off

\`\`\`ts
rules: { "nestjs/guard-ignores-class-decorator": "off" } // or "warning"
\`\`\`
`;

/** `@HasPermissions(…)` for `@HasPermissions("issues:read")`; `@Public()` as written. */
function shortName(written: string): string {
  const open = written.indexOf("(");
  if (open < 0 || written.slice(open) === "()") return written;
  return `${written.slice(0, open)}(…)`;
}

/**
 * The keys a guard reads; null when they are not known (a guard of the project not read). A guard
 * from a package is left out: its code is not read, so it reads nothing as far as this rule knows.
 */
function keyReads(guard: GuardRef): readonly KeyRead[] | null {
  switch (guard.kind) {
    case "passport":
    case "package":
      return [];
    case "class":
      return guard.reads;
    case "unread":
      return null;
    default: {
      const unreachable: never = guard;
      return unreachable;
    }
  }
}

function guardName(guard: GuardRef): string {
  return guard.kind === "class" || guard.kind === "package" ? guard.name : guard.written;
}

/** What a class decorator means for one route: nothing, read from the handler only, or not known. */
type RouteRead =
  | { kind: "fine" }
  | { kind: "ignored"; guards: GuardRef[]; key: MetaKey }
  | { kind: "unknown"; applied: AppliedGuard[] };

function routeRead(route: RouteAuth, mark: MetaMark): RouteRead {
  if (route.view.route.marks.some((one) => sameKey(one.key, mark.key))) return { kind: "fine" };
  const readers: GuardRef[] = [];
  let key = mark.key;
  const unknown: AppliedGuard[] = [];
  for (const applied of route.guards) {
    const { guard } = applied;
    const reads = keyReads(guard);
    if (reads === null) {
      unknown.push(applied);
      continue;
    }
    const own = reads.filter((read) => sameKey(read.key, mark.key));
    if (own.length === 0) continue;
    // An authentication guard that ignores a public mark is `convention/unauthenticated-route`'s finding.
    if (authenticates(guard) && own.some((read) => read.lets)) return { kind: "fine" };
    if (readsAt(own, mark, "class")) return { kind: "fine" };
    key = own[0]?.key ?? key;
    readers.push(guard);
  }
  if (unknown.length > 0) return { kind: "unknown", applied: unknown };
  return readers.length === 0 ? { kind: "fine" } : { kind: "ignored", guards: readers, key };
}

/** A key as a message names it: `PERMISSIONS`. */
function keyPhrase(key: MetaKey): string {
  return `\`${key.exported?.name ?? key.text}\``;
}

function names(list: readonly string[]): string {
  const quoted = list.map((one) => `\`${one}\``);
  return quoted.length <= 1
    ? (quoted[0] ?? "")
    : `${quoted.slice(0, -1).join(", ")} and ${quoted.at(-1) ?? ""}`;
}

/** The guards once each, by name, in the order first met. */
function distinct<T extends { guard: GuardRef }>(list: readonly T[]): T[] {
  const seen = new Set<string>();
  return list.filter(({ guard }) => {
    const id = guardName(guard);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/**
 * What makes a key built at run time readable: a decorator made with `Reflector.createDecorator()`
 * is its own key, when the project's NestJS has it (10.2.0 and later) and the key is set by a
 * decorator of the project, whose name the example uses.
 */
export function unreadKeyHint(mark: UnreadMark, createDecorator: boolean): string {
  if (!createDecorator || mark.decorator === null) {
    return "give `SetMetadata` a string literal or a `const` as its key, so the guard's read can be matched to it";
  }
  const name = mark.decorator;
  return `a key built at run time cannot be read; \`Reflector.createDecorator()\` (NestJS 10.2.0 or later) gives a typed key that can: \`const ${name} = Reflector.createDecorator<…>()\`, read with \`reflector.get(${name}, context.getHandler())\``;
}

/** One "not checked" for a class decorator, naming each guard of its routes that is not read. */
function unknownOf(applied: readonly AppliedGuard[], mark: MetaMark, controller: string): Unknown {
  const guards = distinct(applied);
  const plural = guards.length > 1;
  return {
    message: `not checked: whether ${names(guards.map(({ guard }) => guardName(guard)))} ${plural ? "read" : "reads"} ${keyPhrase(mark.key)} from the class: ${plural ? "they are not guard classes stateward reads" : "it is not a guard class stateward reads"}`,
    hint: guards.every(({ level }) => level === "global")
      ? "pass the guard class by name to `useGlobalGuards` or an `APP_GUARD` provider"
      : `pass the guard class to \`@UseGuards\` on \`${controller}\` by name`,
    location: mark.location,
  };
}

/**
 * A class decorator that calls a function of a package, where a guard of the project reads a key
 * from the handler only: whether the decorator sets that key is not known, since the package's
 * code is not read. Reading the class too makes the routes checkable.
 */
function packageMarkUnknown(
  mark: PackageMark,
  handlerOnly: readonly { guard: GuardRef; read: KeyRead }[],
): Unknown | undefined {
  const [project] = handlerOnly;
  if (project === undefined) return undefined;
  return {
    message: `not checked: whether \`${mark.name}\` sets metadata a guard reads: it is a function of \`${mark.package}\``,
    hint: `to check these routes, read the class too: \`reflector.getAllAndOverride(${project.read.key.text}, [context.getHandler(), context.getClass()])\``,
    location: mark.location,
  };
}

/** The class decorators every guard of the routes reads from the handler only, and what is not known. */
export function ignoredClassDecorators(routes: readonly RouteAuth[]): {
  problems: Problem[];
  unknowns: Unknown[];
} {
  const problems: Problem[] = [];
  const unknowns: Unknown[] = [];
  const byController = new Map<string, RouteAuth[]>();
  for (const route of routes) {
    const { location } = route.view.controller;
    const key = `${location.file}:${String(location.start)}`;
    byController.set(key, [...(byController.get(key) ?? []), route]);
  }
  for (const own of byController.values()) {
    const [first] = own;
    if (first === undefined) continue;
    const controller = first.view.controller;
    // The decorator uses a finding is already about: one use gives one message.
    const reported = new Set<string>();
    for (const mark of controller.marks) {
      const reads = own.map((route) => ({ route, read: routeRead(route, mark) }));
      const ignored = reads.flatMap(({ route, read }) =>
        read.kind === "ignored" ? [{ route, read }] : [],
      );
      const [one] = ignored;
      if (one === undefined) {
        const unknown = reads.flatMap(({ read }) => (read.kind === "unknown" ? read.applied : []));
        if (unknown.length > 0) {
          unknowns.push(unknownOf(unknown, mark, controller.name));
          reported.add(`${mark.location.file}:${String(mark.location.start)}`);
        }
        continue;
      }
      reported.add(`${mark.location.file}:${String(mark.location.start)}`);
      const readers = ignored.flatMap(({ read }) => read.guards);
      const guards = [...new Set(readers.map((guard) => guardName(guard)))];
      const decorator = shortName(mark.written);
      const which =
        ignored.length === 1
          ? `\`${routeText(one.route.view)}\` runs`
          : ignored.length === own.length
            ? `the ${String(ignored.length)} routes of \`${controller.name}\` run`
            : `${String(ignored.length)} routes of \`${controller.name}\` run`;
      const hint = `read the class too: \`reflector.getAllAndOverride(${one.read.key.text}, [context.getHandler(), context.getClass()])\`, or move the decorator to each method`;
      problems.push({
        message: `\`${decorator}\` is on the class, but ${names(guards)} ${guards.length === 1 ? "reads" : "read"} ${keyPhrase(one.read.key)} only from the handler, so ${which} without it`,
        hint,
        location: mark.location,
        related: ignored.map(({ route }) => ({
          location: route.view.route.location,
          message: `\`${routeText(route.view)}\` runs without \`${decorator}\``,
        })),
      });
    }
    // A decorator whose key is not read: whether a handler-only read misses it is not known.
    const applied = own.flatMap(({ guards }) => guards);
    const handlerOnly = applied.flatMap(({ guard }) =>
      (keyReads(guard) ?? []).filter((read) => !read.class).map((read) => ({ guard, read })),
    );
    for (const mark of controller.packageMarks) {
      if (reported.has(`${mark.location.file}:${String(mark.location.start)}`)) continue;
      const unknown = packageMarkUnknown(mark, handlerOnly);
      if (unknown !== undefined) unknowns.push(unknown);
    }
    // A key that is not read may be any key, so whether a guard reads it from the class is not
    // known; with no guard, nothing reads it.
    if (applied.length === 0) continue;
    for (const mark of controller.unreadMarks) {
      unknowns.push({
        message: `not checked: whether the guards of \`${controller.name}\` read \`${shortName(mark.written)}\`: its key is not a literal or a constant`,
        hint: unreadKeyHint(mark, controller.createDecorator),
        location: mark.location,
      });
    }
  }
  return { problems, unknowns };
}

export const guardIgnoresClassDecorator = defineRule({
  kind: "project",
  meta: {
    description:
      "A metadata decorator on a NestJS controller class that every guard of its routes reads only from the handler (`reflector.get(KEY, context.getHandler())`): the routes run without it.",
    summary: "a controller decorator its guards read only from the handler",
    defaultSeverity: "error",
    tier: "core",
    group: "guards",
    explain: EXPLAIN,
  },
  summarize: (ctx) => readFile(ctx),
  check(summaries, ctx) {
    const { files, model } = projectOf(summaries);
    reportAll(ctx, ignoredClassDecorators(authOf(files, model.routes).routes));
  },
});
