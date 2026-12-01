// `stateward routes`: every route the nestjs pack reads, with what each parameter receives.
import type { Json, PluginReport, ReportInput, ReportOutput, ReportPlace } from "@stateward/core";
import type { FileModel } from "./model.js";
import { buildModel, RULE_ID } from "./received.js";
import type { ParamView, RouteView } from "./received.js";
import { inputFindings, propertiesOf } from "./validators.js";
import { authOf, guardsText } from "./auth.js";
import type { InputResult, PropertyView } from "./validators.js";

/**
 * The summaries are the rule's own (`readFile`), written by this pack: the guard checks the parts
 * the report reads, so a summary from another version of the pack is skipped, not misread.
 */
function isFileModel(value: Json): value is FileModel {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return ["apps", "appPipes", "appGuards", "providers", "controllers", "unread"].every((key) =>
    Array.isArray(Reflect.get(value, key)),
  );
}

const PACK_RULES = [
  RULE_ID,
  "nestjs/validator-type-mismatch",
  "nestjs/optional-allows-null",
  "nestjs/conversion-gives-wrong-value",
  "nestjs/undeclared-fields-accepted",
  "nestjs/convention/unauthenticated-route",
  "nestjs/singleton-becomes-request-scoped",
  "nestjs/config-type-mismatch",
  "nestjs/body-dropped-by-204",
];

function at(place: ReportPlace): string {
  return `${place.file}:${String(place.line)}`;
}

/** The properties of a parameter's DTO, when a `ValidationPipe` reads it. */
function propertiesOfParam(param: ParamView, result: InputResult): PropertyView[] {
  return param.use?.validation.runs === true ? propertiesOf(param.use, result) : [];
}

function rowOf(
  view: RouteView,
  place: ReportInput["place"],
  result: InputResult,
  guards: string,
): Json {
  const where = place(view.route.location);
  return {
    method: view.route.method,
    path: view.path,
    controller: view.controller.name,
    handler: view.route.handler,
    file: where.file,
    line: where.line,
    guards,
    pipes: view.pipes,
    multipart: view.route.multipart || view.controller.multipart,
    nestMajor: view.app?.nestMajor ?? view.controller.nestMajor,
    params: view.params.map((param) => ({
      name: param.param.name,
      decorator: param.param.decorator,
      declared: param.param.declared,
      metadata: param.param.metadata.kind === "emitted" ? param.param.metadata.type : null,
      receives: param.receives,
      findings: param.problems.map((problem) => ({ rule: RULE_ID, message: problem.message })),
      notChecked: param.unknowns.map((unknown) => unknown.message),
      properties: propertiesOfParam(param, result).map((property) => ({
        name: property.name,
        declared: property.declared,
        accepts: property.accepts,
        rules: property.rules,
      })),
    })),
  };
}

function padded(rows: readonly (readonly string[])[]): string[] {
  const widths = rows.reduce<number[]>(
    (max, row) => row.map((cell, index) => Math.max(max[index] ?? 0, cell.length)),
    [],
  );
  return rows.map((row) =>
    row
      .map((cell, index) => (index === row.length - 1 ? cell : cell.padEnd(widths[index] ?? 0)))
      .join("  ")
      .trimEnd(),
  );
}

function textOf(
  view: RouteView,
  place: ReportInput["place"],
  result: InputResult,
  guards: string,
): string {
  const head = `${view.route.method} ${view.path ?? "(path not read)"}  ${view.controller.name}.${view.route.handler}  ${at(place(view.route.location))}`;
  const lines = padded(
    view.params.map((param) => [
      `    ${param.param.name}`,
      param.param.decorator,
      param.param.declared,
      `receives ${param.receives}`,
      param.problems.length > 0 ? RULE_ID : param.unknowns.length > 0 ? "not checked" : "",
    ]),
  );
  const params = view.params.flatMap((param, index) => [
    lines[index] ?? "",
    ...padded(
      propertiesOfParam(param, result).map((property) => [
        `      ${property.name}`,
        property.declared,
        `accepts ${property.accepts}`,
        property.rules.join(", "),
      ]),
    ),
  ]);
  return [
    head,
    `  guards: ${guards}`,
    `  pipes: ${view.pipes.length === 0 ? "none" : view.pipes.join(", ")}`,
    ...(view.route.multipart || view.controller.multipart ? ["  body: multipart form data"] : []),
    ...(params.length === 0 ? [] : ["  parameters:", ...params]),
  ].join("\n");
}

function plural(count: number, one: string, many = `${one}s`): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

function run(input: ReportInput): ReportOutput {
  const summaries = new Map<string, FileModel>();
  // Every rule of the pack summarizes files with the same model: the first one that ran.
  const ran = PACK_RULES.map((rule) => input.projectSummaries(rule)).find(
    (found) => found !== undefined,
  );
  for (const [file, summary] of ran ?? []) {
    if (isFileModel(summary)) summaries.set(file, summary);
  }
  const model = buildModel(summaries);
  const result = inputFindings(model);
  const files = [...summaries.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, file]) => file);
  const guards = new Map(
    authOf(files, model.routes).routes.map((route) => [route.view, guardsText(route)]),
  );
  if (model.routes.length === 0) {
    return {
      rows: [],
      text: "No NestJS route found: no class with `@Controller` from `@nestjs/common` and a route decorator such as `@Get`.\n",
    };
  }
  const apps = [...summaries.values()].flatMap((file) => file.apps);
  const appLines = apps.map(
    (app) =>
      `app: ${at(input.place(app.location))}, ${app.nestMajor === null ? "Nest version not known (not checked where it matters)" : `Nest ${String(app.nestMajor)}`}`,
  );
  const reported = model.routes
    .flatMap((view) => view.params)
    .filter((param) => param.problems.length > 0);
  const unchecked =
    model.unknowns.length +
    model.routes
      .flatMap((view) => view.params)
      .reduce((sum, param) => sum + param.unknowns.length, 0);
  const properties = new Set(
    result.findings.flatMap((finding) =>
      finding.fields.map((field) => `${field.file}:${String(field.start)}`),
    ),
  );
  const summary = [
    plural(model.routes.length, "route"),
    `${plural(reported.length, "parameter")} reported by ${RULE_ID}`,
    ...(properties.size > 0
      ? [
          `${plural(properties.size, "DTO property", "DTO properties")} reported by the validator rules`,
        ]
      : []),
    ...(unchecked > 0
      ? [`${plural(unchecked, "place")} not checked (\`stateward check --verbose\` lists them)`]
      : []),
  ].join(", ");
  return {
    rows: model.routes.map((view) => rowOf(view, input.place, result, guards.get(view) ?? "none")),
    text: `${[
      ...appLines,
      ...(appLines.length > 0 ? [""] : []),
      ...model.routes
        .map((view) => textOf(view, input.place, result, guards.get(view) ?? "none"))
        .join("\n\n")
        .split("\n"),
      "",
      `${summary}.`,
    ].join("\n")}\n`,
  };
}

export const routesReport: PluginReport = {
  help: "List every NestJS route: its method and path, the guards and pipes that run, what each parameter receives against its declared type, and what each DTO property accepts.",
  run,
};
