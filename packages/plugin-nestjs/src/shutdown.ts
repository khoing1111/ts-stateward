// Whether the shutdown hooks of the project's classes run when the process gets SIGTERM: only
// when the app calls `enableShutdownHooks()` (or closes itself). Pure: `nestjs/shutdown-hooks-not-enabled`
// reports from it.
import { SHUTDOWN_HOOKS, SHUTDOWN_HOOKS_STATED, statedFor } from "./facts.js";
import type { AppShutdown, FileModel, ShutdownClass } from "./model.js";
import type { Problem } from "./received.js";
import type { ScopeResult } from "./scope.js";

function quoted(names: readonly string[]): string {
  const marked = names.map((name) => `\`${name}\``);
  if (marked.length <= 1) return marked.join("");
  return `${marked.slice(0, -1).join(", ")} and ${marked[marked.length - 1] ?? ""}`;
}

/** "`onModuleDestroy` in 3 classes never runs", "`a` and `b` in `Pool` never run". */
function headline(classes: readonly ShutdownClass[]): string {
  const hooks = SHUTDOWN_HOOKS.filter((hook) =>
    classes.some((one) => one.hooks.some((found) => found.name === hook)),
  );
  const where =
    classes.length === 1 ? `\`${classes[0]?.name ?? ""}\`` : `${String(classes.length)} classes`;
  return `${quoted(hooks)} in ${where} never ${hooks.length === 1 ? "runs" : "run"} on SIGTERM`;
}

function problemAt(app: AppShutdown, classes: readonly ShutdownClass[]): Problem {
  return {
    message: `${headline(classes)}: the app does not call \`enableShutdownHooks()\``,
    hint: `call \`${app.variable ?? "app"}.enableShutdownHooks()\` after \`NestFactory.${app.factory}\``,
    location: app.location,
    related: classes.flatMap((one) =>
      one.hooks.map((hook) => ({
        location: hook.location,
        message: `\`${one.name}.${hook.name}\` runs only when the app shuts down`,
      })),
    ),
  };
}

/** `nestjs/shutdown-hooks-not-enabled` over the project. */
export function shutdownFindings(files: readonly FileModel[]): ScopeResult {
  const classes = files.flatMap((file) => file.shutdownClasses);
  const apps = files.flatMap((file) => file.shutdowns);
  const result: ScopeResult = { problems: [], unknowns: [] };
  if (classes.length === 0) return result;
  // Which classes an app runs is decided by its module graph, which the pack does not read: once
  // one app enables the hooks, an app that does not may run none of these classes.
  const someEnabled = apps.some((app) => app.hooks.kind === "enabled");
  for (const app of apps) {
    const { hooks } = app;
    switch (hooks.kind) {
      case "enabled":
        break;
      case "unread":
        result.unknowns.push({
          message: hooks.message,
          hint: hooks.hint,
          location: hooks.location,
        });
        break;
      case "not-enabled": {
        const stated = statedFor(SHUTDOWN_HOOKS_STATED, app.location.file);
        if (stated.kind === "unread") {
          result.unknowns.push({
            message: `not checked: ${SHUTDOWN_HOOKS_STATED.what}: ${stated.reason}`,
            hint:
              stated.hint ??
              "call `enableShutdownHooks()` if the app's classes have shutdown hooks",
            location: app.location,
          });
        } else if (someEnabled) {
          result.unknowns.push({
            message:
              "not checked: which classes with shutdown hooks the app runs: another app enables them",
            hint: `call \`${app.variable ?? "app"}.enableShutdownHooks()\` in this app too if its modules have shutdown hooks`,
            location: app.location,
          });
        } else {
          result.problems.push(problemAt(app, classes));
        }
        break;
      }
      default: {
        const unreachable: never = hooks;
        return unreachable;
      }
    }
  }
  return result;
}
