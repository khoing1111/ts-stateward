import { defineRule } from "@stateward/core";
import type { NoOptions } from "@stateward/core";
import type { ClassInfo, ThrowsAnalysis } from "@stateward/plugin-errors";
import { routeText } from "./auth.js";
import {
  HINTS,
  characters,
  keyOf,
  nameOf,
  openHint,
  placeOf,
  needsOf,
  thrownBy,
  unknownReasons,
} from "./errors-500.js";
import type { Found, Reason } from "./errors-500.js";
import type { FileModel } from "./model.js";
import { projectOf, reportAll } from "./project.js";
import { readErrorRoutes } from "./read-errors.js";
import type { ErrorRoutesFile, HandlerRead } from "./read-errors.js";
import type { Problem, RouteView, Unknown } from "./received.js";

const NOT_FOUND = "package:@nestjs/common#NotFoundException";
const HTTP_EXCEPTION = "package:@nestjs/common#HttpException";
const MAX_HEADLINE_CHARACTERS = 100;

const EXPLAIN = `# nestjs/delete-returns-404

A \`@Delete\` route that can answer 404 Not Found, in a project whose convention is that a delete succeeds when the resource is already gone. Turning on the add-on states that convention.

\`\`\`ts example-bad
import { Controller, Delete, Module, NotFoundException, Param } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

const issues = new Map<string, string>();

@Controller("issues")
export class IssuesController {
  @Delete(":id")
  remove(@Param("id") id: string) {
    if (!issues.has(id)) throw new NotFoundException();
    issues.delete(id);
  }
}

@Module({ controllers: [IssuesController] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
\`\`\`

Answer success when the resource is missing:

\`\`\`ts example-good
import { Controller, Delete, Module, Param } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

const issues = new Map<string, string>();

@Controller("issues")
export class IssuesController {
  @Delete(":id")
  remove(@Param("id") id: string) {
    issues.delete(id);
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

In some projects a delete answers success whether or not the resource still exists: a client that retries a delete, or two clients that delete the same thing, both get success. A 404 from one route of such a project breaks that convention for its clients.

- **What it reports:** a \`@Delete\` route from which a \`NotFoundException\` (or a subclass, or \`new HttpException(…, 404)\` thrown in the handler) is certainly thrown, as \`errors/throws\` reads the handler and the functions it calls. It cannot tell "this resource is missing" from "its parent is missing": both answer 404.
- **When it applies:** only when the add-on is turned on (\`addons: ["nestjs/delete-returns-404"]\`); it is off by default.
- **Why:** the convention is the team's, so the rule is opt-in.
- **An exception:** a route that answers 404 on purpose (its parent is missing) takes \`// stateward-ignore nestjs/delete-returns-404: <reason>\`, and a folder with another convention takes \`overrides\`.

It needs the errors pack in \`plugins\`. The rule is experimental: its findings have not yet been measured on enough real projects.

## When it says “not checked”

- an error the route may throw that may already be caught, and a call the errors pack cannot follow;
- an \`HttpException\` thrown with a status that is not one number, or thrown in a function the handler calls;
- a route stateward does not read;
- a handler whose throws are not known;
- an error class whose parent class cannot be followed.

## What it does not catch

- exception filters: a filter that turns the 404 into success is not read;
- a subclass of \`HttpException\` that passes 404 to \`super\`.

## Turn it on or off

\`\`\`ts
addons: ["nestjs/delete-returns-404"] // deletes succeed when the resource is already gone
rules: { "nestjs/delete-returns-404": "off" } // or "warning"
\`\`\`
`;

/** Whether a class is a 404: `NotFoundException` or a subclass of it; null when it cannot be told. */
function isNotFound(analysis: ThrowsAnalysis, id: string): boolean | null {
  const seen = new Set<string>();
  for (let at: string | null = id; at !== null && !seen.has(at);) {
    if (at === NOT_FOUND) return true;
    if (at === HTTP_EXCEPTION) return false;
    seen.add(at);
    const info: ClassInfo | undefined = analysis.classes[at];
    if (info === undefined || info.open) return null;
    at = info.parent;
  }
  return false;
}

function problemOf(view: RouteView, related: Problem["related"]): Problem {
  return {
    message: `\`${routeText(view)}\` can answer 404, but the project's deletes succeed on a missing resource`,
    hint: "answer success when the resource is missing: remove the check that throws `NotFoundException`",
    location: view.route.location,
    related,
  };
}

function unknownOf(view: RouteView, reasons: readonly Reason[]): Unknown | undefined {
  const [first] = reasons;
  if (first === undefined) return undefined;
  const head = `not checked: whether \`${routeText(view)}\` can answer 404: `;
  const more = reasons.length - 1;
  const tail = more > 0 ? `, and ${String(more)} more` : "";
  const text =
    characters(`${head}${first.text}${tail}`) > MAX_HEADLINE_CHARACTERS && more > 0
      ? `${head}${first.text}, and more`
      : `${head}${first.text}${tail}`;
  return { message: text, hint: first.hint, location: view.route.location, ...needsOf(reasons) };
}

/** The findings of one `@Delete` route. */
function routeFindings(
  view: RouteView,
  handler: HandlerRead,
  analysis: ThrowsAnalysis,
  found: Found,
): void {
  const fn = handler.id === null ? undefined : analysis.functions[handler.id];
  if (fn === undefined) {
    const unknown = unknownOf(view, [
      { text: `what \`${view.route.handler}()\` throws is not known`, hint: HINTS.handler },
    ]);
    if (unknown !== undefined) found.unknowns.push(unknown);
    return;
  }
  const reasons: Reason[] = [];
  for (const [id, { certain, origin }] of thrownBy(fn)) {
    const name = nameOf(analysis.classes, id);
    let notFound = isNotFound(analysis, id);
    if (id === HTTP_EXCEPTION) {
      const direct = handler.places.filter((place) => place.kind === "throw" && place.id === id);
      const statuses = direct.map((place) => (place.kind === "throw" ? place.status : null));
      if (direct.length > 0 && statuses.includes(404)) notFound = true;
      else if (direct.length === 0) {
        reasons.push({
          text: "`HttpException` is thrown in a function the handler calls",
          hint: "throw `NotFoundException` or another `HttpException` subclass there",
        });
        continue;
      } else if (statuses.some((status) => status === null || status === undefined)) {
        reasons.push({
          text: "`HttpException` is thrown with a status stateward does not read",
          hint: "pass the status as a number literal, or throw `NotFoundException` or another `HttpException` subclass",
        });
        continue;
      }
    }
    if (notFound === null) {
      reasons.push({
        text: `what \`${name}\` extends is not known`,
        hint: openHint(id, name, analysis.classes[id]),
      });
      continue;
    }
    if (!notFound) continue;
    if (!certain) {
      reasons.push({ text: `\`${name}\` may already be caught`, hint: HINTS.possible });
      continue;
    }
    const place = placeOf(handler.places, id, analysis.functions);
    const related: Problem["related"] = [];
    if (place !== undefined) {
      related.push({
        location: place.location,
        message:
          place.kind === "call"
            ? `\`${place.text}\` can throw \`${name}\``
            : `\`${name}\` is thrown here`,
      });
    } else if (origin !== undefined) {
      related.push({ location: origin.location, message: `\`${name}\` is thrown here` });
    }
    found.problems.push(problemOf(view, related));
    return;
  }
  reasons.push(...unknownReasons(fn));
  const unknown = unknownOf(view, reasons);
  if (unknown !== undefined) found.unknowns.push(unknown);
}

/** The `@Delete` routes that can answer 404, and those not checked. */
export function deleteFindings(
  summaries: ReadonlyMap<string, ErrorRoutesFile>,
  analysis: ThrowsAnalysis,
): Found {
  const models = new Map<string, FileModel>();
  const handlers = new Map<string, HandlerRead>();
  for (const [file, summary] of [...summaries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (summary.model !== null) models.set(file, summary.model);
    for (const one of summary.handlers) handlers.set(keyOf(file, one.at), one);
  }
  const found: Found = { problems: [], unknowns: [], unstated: [] };
  for (const view of projectOf(models).model.routes) {
    if (view.route.method !== "DELETE") continue;
    const handler = handlers.get(keyOf(view.route.location.file, view.route.location.start));
    if (handler === undefined) {
      const unknown = unknownOf(view, [
        { text: `the route \`${view.route.handler}()\` is not read`, hint: HINTS.route },
      ]);
      if (unknown !== undefined) found.unknowns.push(unknown);
      continue;
    }
    routeFindings(view, handler, analysis, found);
  }
  return found;
}

export const deleteReturns404 = defineRule<
  ErrorRoutesFile,
  NoOptions,
  string,
  { "errors/throws": ThrowsAnalysis }
>({
  kind: "project",
  meta: {
    description:
      "A `@Delete` route that can answer 404, in a project whose deletes succeed when the resource is already gone: turning on the add-on states that convention.",
    summary: "a delete route that can answer 404 where deletes succeed on a missing resource",
    defaultSeverity: "error",
    tier: "addon",
    addon: "delete-returns-404",
    group: "responses",
    explain: EXPLAIN,
  },
  reads: ["errors/throws"],
  summarize: (ctx) => readErrorRoutes(ctx),
  check(summaries, ctx) {
    reportAll(ctx, deleteFindings(summaries, ctx.analyses["errors/throws"]));
  },
});
