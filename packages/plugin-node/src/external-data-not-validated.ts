import { existsSync } from "node:fs";
import path from "node:path";
import {
  defineRule,
  externalFactOf,
  matchesFile,
  option,
  reportWithheld,
  offByDefaultText,
} from "@stateward/core";
import ts from "@stateward/core/typescript";
import type { FileContext, Fix, TypeShape, OffByDefault } from "@stateward/core";
import { declarationOf, isConst, oneLine, withoutParentheses } from "./syntax.js";
import { guardFunctions, guardName } from "./type-guard.js";

/**
 * Where external data enters: `JSON.parse`, a `fetch` response's `json()`, `process.env`, and a
 * package function or property the config's `facts` mark `external`.
 */
type Source =
  | { readonly kind: "json-parse" }
  | { readonly kind: "response-json"; readonly call: string }
  /**
   * `call`: the code as a message names it (`redis.get()`, `response.data`); `property`: it is a
   * property read, not a call; `type`: the value's type before any check.
   */
  | {
      readonly kind: "external";
      readonly call: string;
      readonly property: boolean;
      readonly type: string;
    }
  /** `key`: the variable's name, when the code names it (`PORT`). */
  | { readonly kind: "env"; readonly key: string | undefined };

/** How far `sourceOf` follows `const`s and property reads back to a source. */
const FOLLOW_DEPTH = 8;

const OPEN = new Set(["any", "unknown"]);

const LEVELS = ["casts", "flows", "any"] as const;
type Level = (typeof LEVELS)[number];

/**
 * The test files of a project: those of stateward's default `exclude`, and the helpers kept in a
 * `test/` or `tests/` folder, which read fixtures and test settings without checking them.
 */
const TEST_FILES = [
  "**/*.test.*",
  "**/*.spec.*",
  "**/*.e2e-spec.*",
  "**/test/**",
  "**/tests/**",
  "**/__tests__/**",
  "**/__mocks__/**",
  "**/__fixtures__/**",
  "**/*.testing.*",
];

/** The folder of the nearest `tsconfig.json` or `package.json` above a file: its project. */
function projectRoot(file: string): string {
  for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, "tsconfig.json")) || existsSync(path.join(dir, "package.json"))) {
      return dir;
    }
    if (path.dirname(dir) === dir) return path.dirname(file);
  }
}

/**
 * The file's path from its project's folder, which the `tests` globs match: a project kept inside
 * a `test/` folder is not skipped whole.
 */
function fromProject(file: string): string {
  return path.relative(projectRoot(file), file).split(path.sep).join("/");
}

/** Whether an expression is `process.env`, or a `const` of the file that holds it. */
function isProcessEnv(ctx: FileContext, node: ts.Expression): boolean {
  const bare = withoutParentheses(node);
  if (ts.isIdentifier(bare)) {
    const declaration = declarationOf(ctx.types, bare);
    return (
      declaration?.getSourceFile() === ctx.sourceFile &&
      ts.isVariableDeclaration(declaration) &&
      isConst(declaration) &&
      declaration.initializer !== undefined &&
      !ts.isIdentifier(withoutParentheses(declaration.initializer)) &&
      isProcessEnv(ctx, declaration.initializer)
    );
  }
  return (
    ts.isPropertyAccessExpression(bare) &&
    bare.name.text === "env" &&
    ts.isIdentifier(bare.expression) &&
    bare.expression.text === "process" &&
    ctx.types.isPlatformName(bare.expression)
  );
}

/** The variable an access of `process.env` reads: `PORT` in `process.env.PORT`. */
function envKey(
  access: ts.PropertyAccessExpression | ts.ElementAccessExpression,
): string | undefined {
  if (ts.isPropertyAccessExpression(access)) return access.name.text;
  const argument = withoutParentheses(access.argumentExpression);
  return ts.isStringLiteral(argument) ? argument.text : undefined;
}

/** The source a `.then` call gives: `fetch(url).then((r) => r.json())`. */
function thenSource(ctx: FileContext, call: ts.CallExpression, depth: number): Source | undefined {
  const callee = withoutParentheses(call.expression);
  const [callback] = call.arguments;
  if (
    !ts.isPropertyAccessExpression(callee) ||
    callee.name.text !== "then" ||
    callback === undefined ||
    !(ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))
  ) {
    return undefined;
  }
  const body = callback.body;
  if (!ts.isBlock(body)) return sourceOf(ctx, body, depth + 1);
  const [only] = body.statements;
  return body.statements.length === 1 &&
    only !== undefined &&
    ts.isReturnStatement(only) &&
    only.expression !== undefined
    ? sourceOf(ctx, only.expression, depth + 1)
    : undefined;
}

/** Whether a call is where the data enters: `JSON.parse(text)`, `res.json()`, `.then(…)` of one. */
function isSourceCall(ctx: FileContext, node: ts.Expression): boolean {
  return (
    ts.isCallExpression(node) &&
    (callSource(ctx, node) !== undefined || thenSource(ctx, node, 0) !== undefined)
  );
}

/** `JSON.<method>` of the platform's `JSON`. */
function isPlatformJson(
  ctx: FileContext,
  callee: ts.Expression,
  method: "parse" | "stringify",
): boolean {
  const bare = withoutParentheses(callee);
  return (
    ts.isPropertyAccessExpression(bare) &&
    bare.name.text === method &&
    ts.isIdentifier(bare.expression) &&
    bare.expression.text === "JSON" &&
    ctx.types.isPlatformName(bare.expression)
  );
}

/** The `x` of `JSON.parse(JSON.stringify(x))`: a copy of a value the code holds, not external data. */
function roundTripOf(ctx: FileContext, node: ts.Expression): ts.Expression | undefined {
  const call = withoutParentheses(node);
  if (!ts.isCallExpression(call) || call.arguments.length !== 1) return undefined;
  if (!isPlatformJson(ctx, call.expression, "parse")) return undefined;
  const [argument] = call.arguments;
  const inner = argument === undefined ? undefined : withoutParentheses(argument);
  if (inner === undefined || !ts.isCallExpression(inner) || inner.arguments.length !== 1) {
    return undefined;
  }
  return isPlatformJson(ctx, inner.expression, "stringify") ? inner.arguments[0] : undefined;
}

/**
 * What `JSON.stringify` makes of a property's type, by the platform's rules (ECMAScript
 * `SerializeJSONProperty`): a `Date` becomes a string (its `toJSON`), a `Map` or a `Set` an empty
 * object, a function or `undefined` is left out, and a `bigint` throws. The names are the
 * platform's types as TypeScript prints them.
 */
type JsonForm = "string" | "empty-object" | "dropped" | "throws" | "same";

function jsonFormOf(text: string): { form: JsonForm; what: string } {
  const members = text.split(" | ").map((member) => member.trim());
  const solid = members.filter((member) => member !== "undefined" && member !== "null");
  if (solid.includes("bigint")) return { form: "throws", what: "a `bigint`" };
  if (solid.includes("Date")) return { form: "string", what: "a `Date`" };
  const collection = solid.find((member) => /^(Readonly)?(Map|Set)</.test(member));
  if (collection !== undefined) {
    return { form: "empty-object", what: `a \`${collection.replace(/<.*$/, "")}\`` };
  }
  if (solid.length > 0 && solid.every((member) => member.includes("=>"))) {
    return { form: "dropped", what: "a function" };
  }
  if (members.includes("undefined")) return { form: "dropped", what: "`undefined`" };
  return { form: "same", what: "" };
}

/**
 * Why the JSON form of `x`'s type does not fit the type a copy is used as: the first property, in
 * the order of the used type, whose JSON form that type does not allow. Undefined when it fits, or
 * when either type is not an object type (then nothing is said).
 */
function roundTripMismatch(
  ctx: FileContext,
  value: ts.Expression,
  used: ts.Node,
): string | undefined {
  const from = ctx.types.propertyTypesOf(value);
  const to = ctx.types.propertyTypesOf(used);
  if (from === undefined || to === undefined) return undefined;
  const name = oneLine(value);
  for (const property of to) {
    const source = from.find((one) => one.name === property.name);
    if (source === undefined) continue;
    const { form, what } = jsonFormOf(source.text);
    const target = jsonFormOf(property.text);
    const targetMembers = property.text.split(" | ").map((member) => member.trim());
    switch (form) {
      case "same":
        break;
      case "throws":
        return `\`${property.name}\` is ${what} in \`${name}\`, and \`JSON.stringify\` throws on it`;
      case "string":
        if (!targetMembers.includes("string")) {
          return `\`${property.name}\` is ${what} in \`${name}\`, and a string after the JSON round trip`;
        }
        break;
      case "empty-object":
        if (target.form === "empty-object") {
          return `\`${property.name}\` is ${what} in \`${name}\`, and \`{}\` after the JSON round trip`;
        }
        break;
      case "dropped":
        if (!property.optional && !targetMembers.includes("undefined")) {
          return `\`${property.name}\` can be ${what} in \`${name}\`, and the JSON round trip leaves it out`;
        }
        break;
      default: {
        const unreachable: never = form;
        return unreachable;
      }
    }
  }
  return undefined;
}

/** `JSON.parse(JSON.stringify(x)) as T`: reported only when the JSON form of `x` does not fit `T`. */
function checkRoundTrip(ctx: FileContext, node: ts.AsExpression | ts.TypeAssertion): boolean {
  let inner = withoutParentheses(node.expression);
  while (
    (ts.isAsExpression(inner) || ts.isTypeAssertionExpression(inner)) &&
    OPEN.has(ctx.types.typeTextOf(inner))
  ) {
    inner = withoutParentheses(inner.expression);
  }
  const value = roundTripOf(ctx, inner);
  if (value === undefined) return false;
  const reason = roundTripMismatch(ctx, value, node.type);
  if (reason !== undefined) {
    ctx.report({
      message: `\`${oneLine(inner)}\` is used as \`${oneLine(node.type)}\`, but ${reason}`,
      hint: `type the copy as the JSON form of \`${oneLine(value)}\`, or convert that property back after parsing`,
      node,
    });
  }
  return true;
}

/**
 * A call or a property read the config's `facts` mark `external`: `redis.get(key)`,
 * `response.data`. Named as `redis.get()` or `response.data`.
 */
function externalSource(
  ctx: FileContext,
  node: ts.CallExpression | ts.PropertyAccessExpression,
): Source | undefined {
  const stated = externalFactOf(node, ctx);
  if (stated === undefined) return undefined;
  const call = ts.isCallExpression(node) ? `${oneLine(node.expression)}()` : oneLine(node);
  if (stated.kind === "unread") {
    // An `external` line left out for the version the project runs: not checked, never a pass.
    reportWithheld(ctx, stated, node, `whether \`${call}\` is data from outside`);
    return undefined;
  }
  return {
    kind: "external",
    call,
    property: !ts.isCallExpression(node),
    type: ctx.types.typeTextOf(node),
  };
}

/** The source a call is, when it is one. */
function callSource(ctx: FileContext, call: ts.CallExpression): Source | undefined {
  const external = externalSource(ctx, call);
  if (external !== undefined) return external;
  const callee = withoutParentheses(call.expression);
  if (!ts.isPropertyAccessExpression(callee)) return undefined;
  if (isPlatformJson(ctx, callee, "parse")) {
    // `JSON.parse(JSON.stringify(x))` copies a value the code holds: `checkRoundTrip` reads it.
    return roundTripOf(ctx, call) === undefined ? { kind: "json-parse" } : undefined;
  }
  if (
    callee.name.text === "json" &&
    call.arguments.length === 0 &&
    ctx.types.platformTypeOf(callee.expression) === "Response"
  ) {
    const receiver = withoutParentheses(callee.expression);
    return {
      kind: "response-json",
      call: ts.isIdentifier(receiver) ? `${receiver.text}.json()` : "Response.json()",
    };
  }
  return undefined;
}

/** The types a source's value has until it is checked: `any`, or a promise of it. */
const UNCHECKED = new Set(["any", "unknown", "Promise<any>", "Promise<unknown>"]);

/** Whether an expression's type is still what the source gives: not narrowed by a check. */
function isUnchecked(ctx: FileContext, node: ts.Expression, source: Source): boolean {
  const text = ctx.types.typeTextOf(node);
  switch (source.kind) {
    case "env":
      return text === "string" || text === "string | undefined";
    case "external":
      // Still the type the package gives it (or the value it promises): no check narrowed it.
      return UNCHECKED.has(text) || text === source.type || text === promised(source.type);
    case "json-parse":
    case "response-json":
      return UNCHECKED.has(text);
    default: {
      const unreachable: never = source;
      return unreachable;
    }
  }
}

/**
 * The source a value comes from, through parentheses, `await`, property reads of an unchecked
 * value, and `const`s of the file (destructured too). Undefined when it comes from none.
 */
function sourceOf(ctx: FileContext, node: ts.Expression, depth: number): Source | undefined {
  if (depth > FOLLOW_DEPTH) return undefined;
  const bare = withoutParentheses(node);
  if (ts.isAwaitExpression(bare)) return sourceOf(ctx, bare.expression, depth + 1);
  if (ts.isCallExpression(bare)) return callSource(ctx, bare) ?? thenSource(ctx, bare, depth);
  if (ts.isConditionalExpression(bare)) {
    return sourceOf(ctx, bare.whenTrue, depth + 1) ?? sourceOf(ctx, bare.whenFalse, depth + 1);
  }
  if (
    ts.isBinaryExpression(bare) &&
    (bare.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
      bare.operatorToken.kind === ts.SyntaxKind.BarBarToken)
  ) {
    return sourceOf(ctx, bare.left, depth + 1) ?? sourceOf(ctx, bare.right, depth + 1);
  }
  if (ts.isPropertyAccessExpression(bare) || ts.isElementAccessExpression(bare)) {
    if (isProcessEnv(ctx, bare.expression)) return { kind: "env", key: envKey(bare) };
    const external = ts.isPropertyAccessExpression(bare) ? externalSource(ctx, bare) : undefined;
    if (external !== undefined) return external;
    if (!OPEN.has(ctx.types.typeTextOf(bare))) return undefined;
    return sourceOf(ctx, bare.expression, depth + 1);
  }
  if (!ts.isIdentifier(bare)) return undefined;
  const declaration = declarationOf(ctx.types, bare);
  if (declaration?.getSourceFile() !== ctx.sourceFile) return undefined;
  if (ts.isVariableDeclaration(declaration)) {
    return isConst(declaration) && declaration.initializer !== undefined
      ? sourceOf(ctx, declaration.initializer, depth + 1)
      : undefined;
  }
  if (ts.isBindingElement(declaration) && ts.isObjectBindingPattern(declaration.parent)) {
    const variable = declaration.parent.parent;
    // `const { PORT } = process.env`
    if (
      ts.isVariableDeclaration(variable) &&
      isConst(variable) &&
      variable.initializer !== undefined &&
      isProcessEnv(ctx, variable.initializer)
    ) {
      const property = declaration.propertyName ?? declaration.name;
      return {
        kind: "env",
        key: ts.isIdentifier(property) || ts.isStringLiteral(property) ? property.text : undefined,
      };
    }
    if (
      ts.isVariableDeclaration(variable) &&
      isConst(variable) &&
      variable.initializer !== undefined &&
      OPEN.has(ctx.types.typeTextOf(declaration.name))
    ) {
      return sourceOf(ctx, variable.initializer, depth + 1);
    }
  }
  return undefined;
}

/**
 * How a message says what the value is and that it is used as a type: `` `body` is the result of
 * `JSON.parse` and is used as ``, or `` the result of `JSON.parse` is used as `` for the call itself.
 */
function usedAs(ctx: FileContext, node: ts.Expression, source: Source | undefined): string {
  const bare = withoutParentheses(node);
  const value = withoutParentheses(ts.isAwaitExpression(bare) ? bare.expression : bare);
  if (source === undefined || source.kind === "env") {
    return `\`${oneLine(value)}\` is \`${ctx.types.typeTextOf(value)}\` and is used as`;
  }
  const origin = source.kind === "json-parse" ? "`JSON.parse`" : `\`${source.call}\``;
  if (source.kind === "external" && source.property) {
    return oneLine(value) === source.call
      ? `${origin} is used as`
      : `\`${oneLine(value)}\` comes from ${origin} and is used as`;
  }
  if (isSourceCall(ctx, value)) return `the result of ${origin} is used as`;
  return `\`${oneLine(value)}\` is the result of ${origin} and is used as`;
}

/** The type a guard names: `Order` for `Order | undefined`. */
function guardedType(text: string): string {
  const parts = text.split(" | ").filter((part) => part !== "undefined" && part !== "null");
  return parts.length === 0 ? text : parts.join(" | ");
}

/** The object type inside a shape that may also be `undefined` or `null`. */
function objectShape(
  shape: TypeShape | undefined,
): Extract<TypeShape, { kind: "object" }> | undefined {
  if (shape === undefined) return undefined;
  if (shape.kind === "object") return shape;
  if (shape.kind !== "union") return undefined;
  const rest = shape.members.filter(
    (member) =>
      member.kind !== "literal" ||
      (member.literal.value !== undefined && member.literal.value !== null),
  );
  const [only] = rest;
  return rest.length === 1 && only?.kind === "object" ? only : undefined;
}

/** The top-level statement a node is in: the generated guard goes after it. */
function statementOf(node: ts.Node): ts.Node {
  let at = node;
  while (!ts.isSourceFile(at.parent)) at = at.parent;
  return at;
}

/** The names the file declares at its top level. */
function topLevelNames(sourceFile: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  for (const statement of sourceFile.statements) {
    if (
      (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) &&
      statement.name !== undefined
    ) {
      names.add(statement.name.text);
    }
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) names.add(declaration.name.text);
      }
    }
    if (ts.isImportDeclaration(statement)) {
      const bindings = statement.importClause?.namedBindings;
      if (bindings !== undefined && ts.isNamedImports(bindings)) {
        for (const element of bindings.elements) names.add(element.name.text);
      }
    }
  }
  return names;
}

/** The quick fix that writes a type guard for the target type next to the code. */
function guardFix(
  ctx: FileContext,
  node: ts.Node,
  shape: TypeShape | undefined,
  written: string | undefined,
): readonly Fix[] {
  const object = objectShape(shape);
  if (object?.name === undefined) return [];
  const name = guardName(object.name);
  const taken = topLevelNames(ctx.sourceFile);
  if (taken.has(name)) return [];
  const at = statementOf(node).end;
  const form = (nested: "predicate" | "boolean") => ({
    title: `add a type guard \`${name}\` for \`${object.name ?? ""}\``,
    edits: [
      {
        location: { file: ctx.file, start: at, end: at },
        newText: `\n\n${guardFunctions(object, { name, text: written ?? object.text }, nested, taken)}`,
      },
    ],
  });
  return [{ ...form("predicate"), alternatives: [form("boolean")] }];
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/** How long a type may be in a fix line before it is cut. */
const TYPE_IN_HINT = 60;

/** The type's text, cut after a whole word with `…` when it is long. */
function shortType(type: string): string {
  if (type.length <= TYPE_IN_HINT) return type;
  const cut = type.slice(0, TYPE_IN_HINT);
  const space = cut.lastIndexOf(" ");
  return `${space > 0 ? cut.slice(0, space) : cut} …`;
}

/** Whether a name is a type parameter of a function, class or type around the node (`T`). */
function isTypeParameter(node: ts.Node, name: string): boolean {
  for (let at = node.parent; !ts.isSourceFile(at); at = at.parent) {
    if (
      (ts.isFunctionLike(at) ||
        ts.isClassLike(at) ||
        ts.isInterfaceDeclaration(at) ||
        ts.isTypeAliasDeclaration(at)) &&
      at.typeParameters?.some((parameter) => parameter.name.text === name) === true
    ) {
      return true;
    }
  }
  return false;
}

/**
 * The fix line that asks for a check: a guard named after the type when the type is a name, a
 * guard described by what it returns for a type written out, and for a type parameter a parser
 * the caller gives, as no guard can check a type it does not know.
 */
function guardHint(node: ts.Node, type: string, quickFix: boolean): string {
  if (IDENTIFIER.test(type) && isTypeParameter(node, type)) {
    return `check it first: take a parser for \`${type}\` as a parameter, or return \`unknown\` and let the caller check it`;
  }
  const guard = IDENTIFIER.test(type)
    ? `with a type guard \`${guardName(type)}(value: unknown): value is ${type}\``
    : `with a type guard that takes \`unknown\` and returns \`value is ${shortType(type)}\``;
  return `check it first ${guard}, or parse it with a function that takes \`unknown\` and returns that type${quickFix ? " (quick fix)" : ""}`;
}

/** The variable a value is stored in: `url` in `const url = process.env.URL!`. */
function storedIn(node: ts.Node): string | undefined {
  let at = node;
  while (
    ts.isParenthesizedExpression(at.parent) ||
    ts.isAsExpression(at.parent) ||
    ts.isTypeAssertionExpression(at.parent) ||
    ts.isNonNullExpression(at.parent)
  ) {
    at = at.parent;
  }
  const parent = at.parent;
  return ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)
    ? parent.name.text
    : undefined;
}

/**
 * The fix line for an environment variable used as a `string`: it may be missing, and a type guard
 * for `string` would only check that.
 */
function setHint(node: ts.Expression, key: string | undefined): string {
  const name = storedIn(node) ?? variableName(key);
  const label = key ?? oneLine(node);
  return `check that it is set: \`const ${name} = ${oneLine(node)}; if (${name} === undefined) throw new Error(${JSON.stringify(`${label} is not set`)})\``;
}

/** `port` for `PORT`, `apiKey` for `API_KEY`. */
function variableName(key: string | undefined): string {
  if (key === undefined || !/^[A-Za-z][A-Za-z0-9_]*$/.test(key)) return "value";
  const words = key
    .toLowerCase()
    .split("_")
    .filter((word) => word !== "");
  const [first = "value", ...rest] = words;
  return [first, ...rest.map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)].join("");
}

/**
 * The fix line for an environment variable already checked for `undefined` and then converted
 * (`Number(port)`): keep the converted value and check it.
 */
function conversionHint(
  call: ts.CallExpression,
  value: ts.Expression,
  key: string | undefined,
  target: string,
): string | undefined {
  const name = variableName(key);
  if (target === "boolean") {
    return `convert it by comparing: \`const ${name} = ${oneLine(value)} === "true"\``;
  }
  return target === "number"
    ? `convert and check it: \`const ${name} = ${oneLine(call)}; if (!Number.isFinite(${name})) throw …\``
    : undefined;
}

function report(
  ctx: FileContext,
  node: ts.Expression,
  source: Source | undefined,
  printed: string,
  shape: TypeShape | undefined,
  written?: string,
): void {
  // `{ id: string; }` as TypeScript prints it reads `{ id: string }`.
  const target = printed.replace(/; }/g, " }");
  const type = guardedType(target);
  const fixes = guardFix(ctx, node, shape, written);
  const parent = node.parent;
  const converted =
    source?.kind === "env" &&
    ctx.types.typeTextOf(node) === "string" &&
    ts.isCallExpression(parent) &&
    parent.arguments.some((one) => one === node)
      ? conversionHint(parent, node, source.key, target)
      : undefined;
  const unset = source?.kind === "env" && type === "string" ? setHint(node, source.key) : undefined;
  ctx.report({
    message: `${usedAs(ctx, node, source)} \`${target}\` without validation`,
    hint: converted ?? unset ?? guardHint(node, type, fixes.length > 0),
    node,
    fixes: converted === undefined ? fixes : [],
  });
}

/** Where a value is used as a type: that type's text and shape, or undefined when it is open. */
type Place = { readonly text: string; readonly shape: () => TypeShape | undefined };

/** Whether a call is to a global function of the platform (`Number`, `parseInt`). */
function isPlatformConversion(ctx: FileContext, call: ts.CallExpression): boolean {
  const callee = withoutParentheses(call.expression);
  // A global function, not a method such as `console.log`.
  return ts.isIdentifier(callee) && ctx.types.isPlatformName(callee);
}

/**
 * What a platform conversion returns, which the value is used as (`Number(value)` is a
 * `number`). Undefined for a conversion to `string` (`String(value)`), which turns any value into
 * text, and for one that returns nothing.
 */
function conversionPlace(ctx: FileContext, call: ts.CallExpression): Place | undefined {
  const text = ctx.types.typeTextOf(call);
  return OPEN.has(text) || NOT_A_TYPE.has(text)
    ? undefined
    : { text, shape: () => ctx.types.typeShapeOf(call, "type") };
}

/** Return types a value is not used as: nothing, and text (`String(value)`). */
const NOT_A_TYPE = new Set(["void", "undefined", "never", "string"]);

/** Places that accept any value but `null` and `undefined`. */
const ANY_OBJECT = new Set(["{}", "object", "Object"]);

/** `Order` for `Promise<Order>`; undefined for any other type. */
function promised(text: string): string | undefined {
  return /^Promise<(.*)>$/.exec(text)?.[1];
}

/**
 * The type the code uses a value as, where it is assigned to a typed variable, passed, put in a
 * typed object or returned. Undefined when that type is `unknown` or `any`, and for an argument
 * the callee declares `unknown` (it checks the value). `conversion`: the value goes to a platform
 * conversion (`Number(value)`), which is used as what it returns.
 */
function placeOf(
  ctx: FileContext,
  node: ts.Expression,
): { place: Place; conversion: boolean } | undefined {
  const parent = node.parent;
  if (ts.isCallExpression(parent) && parent.arguments.some((one) => one === node)) {
    const index = parent.arguments.findIndex((one) => one === node);
    if (ctx.types.parameterTakesUnknown(parent, index)) return undefined;
    if (isPlatformConversion(ctx, parent)) {
      const place = conversionPlace(ctx, parent);
      return place === undefined ? undefined : { place, conversion: true };
    }
  }
  const contextual = ctx.types.contextualTypeTextOf(node);
  if (contextual === undefined || OPEN.has(contextual) || ANY_OBJECT.has(contextual)) {
    return undefined;
  }
  // A promise of external data returned as `Promise<Order>` is used as an `Order`.
  const inner = promised(contextual);
  if (inner !== undefined && UNCHECKED.has(ctx.types.typeTextOf(node))) {
    const declared = promisedTypeNode(node);
    return {
      place: {
        text: inner,
        shape: () => (declared === undefined ? undefined : ctx.types.typeShapeOf(declared, "type")),
      },
      conversion: false,
    };
  }
  // A return in an async function may also be a promise: `Order | PromiseLike<Order>`.
  const declared = contextual.includes("PromiseLike<") ? promisedTypeNode(node) : undefined;
  if (declared !== undefined) {
    return {
      place: { text: oneLine(declared), shape: () => ctx.types.typeShapeOf(declared, "type") },
      conversion: false,
    };
  }
  return {
    place: { text: contextual, shape: () => ctx.types.typeShapeOf(node, "contextual") },
    conversion: false,
  };
}

/** `Order` in the declared `Promise<Order>` of the function a value is returned from. */
function promisedTypeNode(node: ts.Node): ts.TypeNode | undefined {
  let at = node.parent;
  while (!ts.isSourceFile(at) && !ts.isFunctionLike(at)) at = at.parent;
  if (!ts.isFunctionLike(at) || at.type === undefined || !ts.isTypeReferenceNode(at.type)) {
    return undefined;
  }
  const [only] = at.type.typeArguments ?? [];
  return at.type.typeArguments?.length === 1 ? only : undefined;
}

/** The expressions of a file that are assigned, passed, put in an object or returned. */
function placedValue(node: ts.Node): ts.Expression | undefined {
  if (ts.isVariableDeclaration(node) && node.type !== undefined) return node.initializer;
  if (ts.isPropertyDeclaration(node) && node.type !== undefined) return node.initializer;
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    return ts.isIdentifier(node.left) || ts.isPropertyAccessExpression(node.left)
      ? node.right
      : undefined;
  }
  if (ts.isReturnStatement(node)) return node.expression;
  if (ts.isArrowFunction(node) && !ts.isBlock(node.body)) return node.body;
  if (ts.isPropertyAssignment(node)) return node.initializer;
  return undefined;
}

function checkCast(
  ctx: FileContext,
  node: ts.AsExpression | ts.TypeAssertion | ts.NonNullExpression,
  level: Level,
  reported: Set<ts.Node>,
): void {
  if (ts.isNonNullExpression(node)) {
    const inner = withoutParentheses(node.expression);
    const source = sourceOf(ctx, inner, 0);
    if (source?.kind !== "env" || !isUnchecked(ctx, inner, source)) return;
    reported.add(node);
    report(ctx, inner, source, ctx.types.typeTextOf(node), undefined);
    return;
  }
  if (ts.isConstTypeReference(node.type)) return;
  if (checkRoundTrip(ctx, node)) return;
  const written = ctx.types.typeTextOf(node);
  if (OPEN.has(written)) return;
  const typed = withoutParentheses(node.expression);
  // `body as unknown as Order` comes from the source of `body`.
  let inner = typed;
  while (
    (ts.isAsExpression(inner) || ts.isTypeAssertionExpression(inner)) &&
    OPEN.has(ctx.types.typeTextOf(inner))
  ) {
    inner = withoutParentheses(inner.expression);
  }
  if (ctx.types.isErrorType(inner)) return;
  const source = sourceOf(ctx, inner, 0);
  // `res.json() as Promise<Order>` uses the data as an `Order`.
  const awaited = UNCHECKED.has(ctx.types.typeTextOf(inner)) ? promised(written) : undefined;
  const target = awaited ?? written;
  const typeNode =
    awaited !== undefined &&
    ts.isTypeReferenceNode(node.type) &&
    node.type.typeArguments?.length === 1
      ? node.type.typeArguments[0]
      : node.type;
  // The type as the cast writes it (`api.Order`), which the file can name.
  const named =
    typeNode !== undefined && ts.isTypeReferenceNode(typeNode) ? oneLine(typeNode) : undefined;
  const shape = typeNode === undefined ? undefined : ctx.types.typeShapeOf(typeNode, "type");
  if (source !== undefined && isUnchecked(ctx, inner, source)) {
    reported.add(node);
    report(ctx, inner, source, target, shape, named);
  } else if (
    level === "any" &&
    OPEN.has(ctx.types.typeTextOf(typed)) &&
    !ctx.types.isErrorType(typed)
  ) {
    reported.add(node);
    report(ctx, typed, undefined, target, shape, named);
  }
}

function checkPlaced(
  ctx: FileContext,
  value: ts.Expression,
  level: Level,
  reported: Set<ts.Node>,
): void {
  const bare = withoutParentheses(value);
  if (
    ts.isAsExpression(bare) ||
    ts.isTypeAssertionExpression(bare) ||
    ts.isNonNullExpression(bare) ||
    reported.has(bare)
  ) {
    return;
  }
  const source = sourceOf(ctx, bare, 0);
  if (source !== undefined) {
    if (!isUnchecked(ctx, bare, source)) return;
    const found = placeOf(ctx, value);
    // TypeScript already checks a `string | undefined` against the place's type.
    if (found === undefined || (source.kind === "env" && !found.conversion)) return;
    reported.add(bare);
    report(ctx, bare, source, found.place.text, found.place.shape());
    return;
  }
  if (level !== "any" || ctx.types.typeTextOf(bare) !== "any" || ctx.types.isErrorType(bare)) {
    return;
  }
  const found = placeOf(ctx, value);
  if (found === undefined) return;
  reported.add(bare);
  report(ctx, bare, undefined, found.place.text, found.place.shape());
}

const OPTIONS = {
  level: option.string({
    default: "casts",
    oneOf: LEVELS,
    description:
      'How strict: "casts" reports `as T` and `!` on external data; "flows" also reports external data assigned, passed, returned or converted without a check; "any" also reports `as T` on any `unknown` or `any` value, and any `any` value used as a type.',
  }),
  tests: option.strings({
    default: TEST_FILES,
    description: "Test files, which are not checked (globs from the project's folder).",
  }),
};

/** Off by default since 1.3: 9 of 15 of its findings checked on real projects were right. */
const OFF_BY_DEFAULT: OffByDefault = { since: "1.3", right: 9, checked: 15 };

const EXPLAIN = `# node/external-data-not-validated

By default it reports a type assertion (\`as Order\`) on such data; the \`level\` option also reports assignments, arguments and returns.

\`\`\`ts example-bad
type Order = { id: string; total: number };

export function readOrder(text: string): Order {
  const body = JSON.parse(text);
  return body as Order;
}
\`\`\`

Check the value with a type guard, an assertion function, or a parser that takes \`unknown\`:

\`\`\`ts example-good
type Order = { id: string; total: number };

function isOrder(value: unknown): value is Order {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    "total" in value &&
    typeof value.total === "number"
  );
}

export function readOrder(text: string): Order {
  const body: unknown = JSON.parse(text);
  if (!isOrder(body)) throw new TypeError("not an order");
  return body;
}
\`\`\`

When the type is an object of primitives, literal unions, arrays and nested objects, the quick fix writes a type guard for it after the code (\`isOrder\` above); the code still has to call it. A property that may be \`undefined\` may also be missing, as JSON drops it. An environment variable already checked for \`undefined\` and then converted gets a different fix line: keep the converted value and check it (\`Number.isFinite(port)\`).

## Why it matters

A type assertion tells TypeScript what the data is; nothing checks it when the program runs. JSON from a request, a file or another service can be missing a field, hold a string where a number is declared, or be \`null\`. The error then appears far from where the data came in, or the wrong value is stored. An environment variable is \`string | undefined\`: \`Number(process.env.PORT)\` is \`NaN\` when it is missing or misspelled.

A value counts as checked when it goes through a function recognised by its signature: a type guard \`(value: unknown) => value is T\` used in a condition, an assertion function \`(value: unknown) => asserts value is T\`, or a parser \`(value: unknown) => T\`. Schema libraries' \`parse\` methods have that signature, so they count without being named.

The \`level\` option sets how strict the rule is:

- \`"casts"\` (default): \`as T\` (or \`<T>\`, or \`as Promise<T>\` on \`res.json()\`) on data from a source, and \`!\` on a \`process.env\` value;
- \`"flows"\`: also data from a source assigned to a typed variable, passed as an argument (\`map.set(id, JSON.parse(text))\`), put in a typed object or returned (\`return res.json()\` from a function that returns \`Promise<Order>\`), and a source value passed to a global conversion that returns a number or a boolean (\`Number\`, \`parseInt\`, \`Boolean\`: \`Boolean("false")\` is \`true\`). \`String(value)\` and places typed \`{}\` or \`object\` are not reported: they accept any value. A \`process.env\` value used anywhere else is already checked by TypeScript as \`string | undefined\`;
- \`"any"\`: also \`as T\` on any value typed \`unknown\` or \`any\` (a \`catch\` variable, \`value as unknown as T\`), and every value typed \`any\`, from any origin, used in the places above.

The data is followed through \`await\`, property reads, \`const\`s of the file (destructured too), \`cond ? JSON.parse(raw) : null\`, \`??\` and \`||\`, \`.then((res) => res.json())\`, and \`process.env\` read through \`const env = process.env\` or \`const { PORT } = process.env\`.

\`JSON.parse(JSON.stringify(x))\` is a copy of a value the code holds, not external data. A cast of it is checked against the JSON form of \`x\`'s type, property by property: a \`Date\` becomes a string, a \`Map\` or a \`Set\` becomes \`{}\`, \`undefined\` and functions are left out, and a \`bigint\` makes \`JSON.stringify\` throw. A cast whose type does not fit that form is reported with the property and the reason.

Test files are not checked (option \`tests\`): by default \`*.test.*\`, \`*.spec.*\`, \`*.e2e-spec.*\`, and the files under a \`test/\` or \`tests/\` folder of the project, the folder of the nearest \`tsconfig.json\` or \`package.json\`.

## What it does not catch

- a request body read through a framework: the framework packs check it (\`nestjs/input-type-mismatch\`);
- a value from a source that goes through a \`let\`, a function's return, an array or object literal, or another file before it is used;
- a check that is not a type guard, an assertion or a parser (an \`if\` on one field);
- whether a guard checks what its type says.

## Getting the best from it

State the other sources of the project. A package function or property that returns data from outside the program (a cache, a queue, an HTTP client) is a source once the config's \`facts\` state it \`external: true\`. A function's result, awaited or not, is then read like a \`JSON.parse\` result; a property's value the same way. Name a declaration by its path in the package's types (\`Redis.get\`) or by its own name (\`get\`):

\`\`\`ts
facts: {
  ioredis: { "Redis.get": { external: true }, "Redis.hgetall": { external: true } },
  axios: { "AxiosResponse.data": { external: true } },
},
\`\`\`

With these, \`(await redis.hgetall(key)) as Session\` and \`response.data as Order\` are reported, at every \`level\`. The value counts as checked once a type guard, an assertion or a parser narrows it from the type the package gives it. The rule has no built-in list of packages: a package value is a source only when \`facts\` state it.

## Turn it on or off

${offByDefaultText(OFF_BY_DEFAULT)}

\`\`\`ts
addons: ["node/external-data-not-validated"]
rules: { "node/external-data-not-validated": "error" } // on, as an error
rules: { "node/external-data-not-validated": ["warning", { level: "flows" }] } // also report values used without a cast
\`\`\`
`;

export const externalDataNotValidated = defineRule({
  kind: "file",
  meta: {
    description:
      "External data (`JSON.parse`, a `fetch` response's `json()`, `process.env`, and package values the config's `facts` state as `external`) used as a type without a type guard, an assertion function or a parser: nothing checks it when the program runs. By default only type assertions are reported.",
    summary: "external data used as a type without validation",
    defaultSeverity: "warning",
    tier: "addon",
    addon: "external-data-not-validated",
    offByDefault: OFF_BY_DEFAULT,
    group: "input",
    options: OPTIONS,
    explain: EXPLAIN,
  },
  check(ctx) {
    if (matchesFile(fromProject(ctx.file), ctx.options.tests)) return;
    const level: Level = ctx.options.level;
    const reported = new Set<ts.Node>();
    const visit = (node: ts.Node): void => {
      if (
        ts.isAsExpression(node) ||
        ts.isTypeAssertionExpression(node) ||
        ts.isNonNullExpression(node)
      ) {
        checkCast(ctx, node, level, reported);
      }
      if (level !== "casts") {
        if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
          for (const argument of node.arguments ?? []) {
            if (!ts.isSpreadElement(argument)) checkPlaced(ctx, argument, level, reported);
          }
        }
        const value = placedValue(node);
        if (value !== undefined) checkPlaced(ctx, value, level, reported);
      }
      ts.forEachChild(node, visit);
    };
    visit(ctx.sourceFile);
  },
});
