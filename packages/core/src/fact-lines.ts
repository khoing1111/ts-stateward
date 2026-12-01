/**
 * The `facts` lines a "not checked" finding needs (`Finding.needs`), written into the config file
 * (R128): a line that says the call throws nothing, or one that leaves the class for the developer
 * (`PLACEHOLDER_CLASS`). stateward never chooses a class. The edit is made only where the config
 * states its `facts` as plain object literals; anything computed (a spread, a computed key, a value
 * from elsewhere) gives no edit, as the line could not be placed safely.
 */
import ts from "typescript";
import { VERSIONS_KEY } from "./config.js";
import { PLACEHOLDER_CLASS, factKeyText } from "./package-facts.js";
import type { FactNeed } from "./types.js";

/** Which line to write: the call throws nothing, or it throws a class the developer names. */
export type FactChoice = "nothing" | "classes";

export const FACT_CHOICES: readonly FactChoice[] = ["nothing", "classes"];

/** One edit to the config file's text: replace `start`–`end` with `newText`. */
export type ConfigEdit = { readonly start: number; readonly end: number; readonly newText: string };

/** A line offered for a need: its title, as the editor's menu and `check --fix` show it, and its edit. */
export type FactLineFix = {
  readonly title: string;
  readonly need: FactNeed;
  readonly choice: FactChoice;
  readonly edit: ConfigEdit;
};

/** `throws`, `rejects`, or both, as the title names them. */
function verbOf(need: FactNeed): string {
  const throws = need.states.includes("throws");
  const rejects = need.states.includes("rejects");
  return throws && rejects ? "throws or rejects with" : throws ? "throws" : "rejects with";
}

/** The title of a choice: "state that `Repository.save` throws nothing". */
export function factChoiceTitle(need: FactNeed, choice: FactChoice): string {
  return choice === "nothing"
    ? `state that \`${need.name}\` ${verbOf(need)} nothing`
    : `state what \`${need.name}\` ${verbOf(need)}…`;
}

/** How keys are written: quoted in JSON, as identifiers where they can be in code. */
type Style = "json" | "code";

function keyText(key: string, style: Style): string {
  return style === "code" ? factKeyText(key) : JSON.stringify(key);
}

/** The value of a line: `{ throws: [] }`, or `{ rejects: ["ErrorClass"] }`. */
export function factValueText(need: FactNeed, choice: FactChoice, style: Style = "code"): string {
  const list = choice === "nothing" ? "[]" : `[${JSON.stringify(PLACEHOLDER_CLASS)}]`;
  return `{ ${need.states.map((side) => `${keyText(side, style)}: ${list}`).join(", ")} }`;
}

/** The property of the line under its module: `"Repository.save": { rejects: [] }`. */
function lineText(need: FactNeed, choice: FactChoice, style: Style): string {
  return `${keyText(need.name, style)}: ${factValueText(need, choice, style)}`;
}

/** The module's properties for a new table: its version first, when known, then the line. */
function tableText(need: FactNeed, choice: FactChoice, style: Style): string {
  const version =
    need.version === undefined
      ? []
      : [`${keyText(VERSIONS_KEY, style)}: ${JSON.stringify(need.version)}`];
  return `{ ${[...version, lineText(need, choice, style)].join(", ")} }`;
}

function unwrapped(node: ts.Expression): ts.Expression {
  let current = node;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isTypeAssertionExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

/** The `const` a name of the file is declared with, when it has an initializer. */
function constInitializer(file: ts.SourceFile, name: string): ts.Expression | undefined {
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    if ((statement.declarationList.flags & ts.NodeFlags.Const) === 0) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && declaration.name.text === name) {
        return declaration.initializer;
      }
    }
  }
  return undefined;
}

/**
 * The object literal a config expression is: the literal itself, the one argument of a call
 * (`defineConfig({ … })`), or the literal a `const` of the file holds.
 */
function objectOf(
  file: ts.SourceFile,
  node: ts.Expression,
): ts.ObjectLiteralExpression | undefined {
  const expression = unwrapped(node);
  if (ts.isObjectLiteralExpression(expression)) return expression;
  if (ts.isCallExpression(expression) && expression.arguments.length === 1) {
    const [only] = expression.arguments;
    return only === undefined ? undefined : objectOf(file, only);
  }
  if (ts.isIdentifier(expression)) {
    const initializer = constInitializer(file, expression.text);
    return initializer === undefined ? undefined : objectOf(file, initializer);
  }
  return undefined;
}

/** The config's object: the JSON's root, `export default …` or `module.exports = …`. */
function configObject(file: ts.SourceFile, style: Style): ts.ObjectLiteralExpression | undefined {
  for (const statement of file.statements) {
    if (style === "json" && ts.isExpressionStatement(statement)) {
      return objectOf(file, statement.expression);
    }
    if (ts.isExportAssignment(statement)) return objectOf(file, statement.expression);
    if (
      ts.isExpressionStatement(statement) &&
      ts.isBinaryExpression(statement.expression) &&
      statement.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      statement.expression.left.getText(file) === "module.exports"
    ) {
      return objectOf(file, statement.expression.right);
    }
  }
  return undefined;
}

function nameOf(property: ts.ObjectLiteralElementLike): string | undefined {
  if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property)) {
    return undefined;
  }
  const { name } = property;
  return ts.isIdentifier(name) ||
    ts.isStringLiteral(name) ||
    ts.isNoSubstitutionTemplateLiteral(name)
    ? name.text
    : undefined;
}

/**
 * The property named `key` of an object whose every property has a plain name: `found` with its
 * value when it is an object literal, `absent`, or undefined when the object cannot be read safely
 * (a spread, a computed name, a method) or the value is not an object literal.
 */
function propertyOf(
  object: ts.ObjectLiteralExpression,
  key: string,
): { kind: "found"; value: ts.ObjectLiteralExpression } | { kind: "absent" } | undefined {
  if (object.properties.some((property) => nameOf(property) === undefined)) return undefined;
  const property = object.properties.find((one) => nameOf(one) === key);
  if (property === undefined) return { kind: "absent" };
  if (!ts.isPropertyAssignment(property)) return undefined;
  const value = unwrapped(property.initializer);
  return ts.isObjectLiteralExpression(value) ? { kind: "found", value } : undefined;
}

/** The indentation of the line `offset` is on. */
function indentAt(text: string, offset: number): string {
  const start = text.lastIndexOf("\n", offset - 1) + 1;
  return /^[ \t]*/.exec(text.slice(start))?.[0] ?? "";
}

/**
 * The edit that adds `property` to `object`: after its last property (with a comma), on a new
 * line with the same indentation when the object spans lines, or inside `{}` when it is empty.
 */
function insertInto(
  file: ts.SourceFile,
  object: ts.ObjectLiteralExpression,
  property: string,
): ConfigEdit {
  const text = file.text;
  const last = object.properties.at(-1);
  const close = object.getEnd() - 1;
  if (last === undefined) {
    return { start: object.getStart(file), end: object.getEnd(), newText: `{ ${property} }` };
  }
  const comma = object.properties.hasTrailingComma;
  const after = last.getEnd() + (comma ? text.indexOf(",", last.getEnd()) - last.getEnd() + 1 : 0);
  const multiline = text.slice(object.getStart(file), close).includes("\n");
  if (!multiline) return { start: last.getEnd(), end: last.getEnd(), newText: `, ${property}` };
  const indent = indentAt(text, last.getStart(file));
  return {
    start: after,
    end: after,
    newText: `${comma ? "" : ","}\n${indent}${property}${comma ? "," : ""}`,
  };
}

/** The edit that writes `need`'s line into the config text, or undefined when it cannot be placed. */
export function factLineEdit(
  configFile: string,
  text: string,
  need: FactNeed,
  choice: FactChoice,
): ConfigEdit | undefined {
  const style: Style = configFile.endsWith(".json") ? "json" : "code";
  const file = ts.createSourceFile(
    configFile,
    text,
    ts.ScriptTarget.Latest,
    true,
    style === "json" ? ts.ScriptKind.JSON : ts.ScriptKind.TS,
  );
  const config = configObject(file, style);
  if (config === undefined) return undefined;
  const facts = propertyOf(config, "facts");
  if (facts === undefined) return undefined;
  if (facts.kind === "absent") {
    const table = `${keyText(need.module, style)}: ${tableText(need, choice, style)}`;
    return insertInto(file, config, `${keyText("facts", style)}: { ${table} }`);
  }
  const table = propertyOf(facts.value, need.module);
  if (table === undefined) return undefined;
  if (table.kind === "absent") {
    return insertInto(
      file,
      facts.value,
      `${keyText(need.module, style)}: ${tableText(need, choice, style)}`,
    );
  }
  const line = propertyOf(table.value, need.name);
  // A line for the call is there already: it is not stated twice.
  if (line === undefined || line.kind === "found") return undefined;
  return insertInto(file, table.value, lineText(need, choice, style));
}

/** The lines offered for a finding's needs, each choice of each need that can be placed. */
export function factLineFixes(
  configFile: string,
  text: string,
  needs: readonly FactNeed[],
): FactLineFix[] {
  return needs.flatMap((need) =>
    FACT_CHOICES.flatMap((choice) => {
      const edit = factLineEdit(configFile, text, need, choice);
      return edit === undefined
        ? []
        : [{ title: factChoiceTitle(need, choice), need, choice, edit }];
    }),
  );
}

/** The text with one edit made. */
export function applyConfigEdit(text: string, edit: ConfigEdit): string {
  return text.slice(0, edit.start) + edit.newText + text.slice(edit.end);
}
