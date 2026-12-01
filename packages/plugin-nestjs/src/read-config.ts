// Reads `@nestjs/config` (model.ts `ConfigModel`): the type `ConfigModule.forRoot({ validate })`
// gives the config, a Joi `validationSchema`, and each `config.get("KEY")` with the type of the
// `ConfigService` it is called on.
import ts from "@stateward/core/typescript";
import type { Location, TypeQueries } from "@stateward/core";
import {
  constValue,
  declaredAs,
  isFrom,
  literalText,
  locationOf,
  oneLine,
  unwrapped,
} from "./nest.js";
import type { ConfigModel, ConfigRead, ConfigType } from "./model.js";

const FOR_ROOT: ReadonlySet<string> = new Set(["forRoot"]);
const READS: ReadonlySet<string> = new Set(["get", "getOrThrow"]);

export function emptyConfig(): ConfigModel {
  return { validated: [], joi: [], reads: [], unread: [], envReads: [] };
}

function configType(types: TypeQueries, node: ts.TypeNode): ConfigType | undefined {
  const properties = types.propertyTypesOf(node);
  return properties === undefined
    ? undefined
    : {
        name: oneLine(node),
        properties: properties.map(({ name, text, optional }) => ({ name, text, optional })),
      };
}

/** The declared return type of the `validate` option: a function, or a name of one. */
function validateType(types: TypeQueries, node: ts.Expression): ts.TypeNode | undefined {
  const bare = unwrapped(node);
  if (ts.isArrowFunction(bare) || ts.isFunctionExpression(bare)) return bare.type;
  const found = declaredAs(types, bare);
  if (found.kind !== "own") return undefined;
  if (ts.isFunctionDeclaration(found.node)) return found.node.type;
  if (ts.isVariableDeclaration(found.node) && found.node.initializer !== undefined) {
    const init = unwrapped(found.node.initializer);
    if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) return init.type;
  }
  return undefined;
}

/**
 * The declared return type of `{ validate }`: the name of a shorthand property resolves to the
 * property, not to the function, so the function is found by its name in the file.
 */
function shorthandType(types: TypeQueries, name: ts.Identifier): ts.TypeNode | undefined {
  for (const statement of name.getSourceFile().statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === name.text) {
      return statement.type;
    }
    if (ts.isVariableStatement(statement)) {
      const found = statement.declarationList.declarations.find(
        (one) => ts.isIdentifier(one.name) && one.name.text === name.text,
      );
      if (found !== undefined) {
        return found.initializer === undefined ? undefined : validateType(types, found.initializer);
      }
    }
    const bindings = ts.isImportDeclaration(statement)
      ? statement.importClause?.namedBindings
      : undefined;
    if (bindings !== undefined && ts.isNamedImports(bindings)) {
      const found = bindings.elements.find((one) => one.name.text === name.text);
      if (found !== undefined) return validateType(types, found.name);
    }
  }
  return undefined;
}

/** `ConfigModule.forRoot({ … })`: its `validate` type or Joi schema, added to `model`. */
export function readForRoot(types: TypeQueries, call: ts.CallExpression, model: ConfigModel): void {
  if (!ts.isPropertyAccessExpression(call.expression)) return;
  if (isFrom(types, call.expression.name, "@nestjs/config", FOR_ROOT) === undefined) return;
  const first = call.arguments[0];
  const options =
    first === undefined
      ? undefined
      : ts.isObjectLiteralExpression(unwrapped(first))
        ? unwrapped(first)
        : constValue(types, first);
  if (options === undefined || !ts.isObjectLiteralExpression(options)) return;
  for (const property of options.properties) {
    if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property)) continue;
    const name = property.name.getText();
    if (name === "validationSchema") model.joi.push(locationOf(property));
    if (name !== "validate") continue;
    const written = ts.isPropertyAssignment(property)
      ? validateType(types, property.initializer)
      : shorthandType(types, property.name);
    const read = written === undefined ? undefined : configType(types, written);
    if (read === undefined) {
      model.unread.push({
        message:
          "not checked: whether `ConfigService` reads match the config type: `validate` has no declared return type",
        hint: "declare what `validate` returns, for example `(raw: Record<string, unknown>): Env`",
        location: locationOf(property),
      });
    } else {
      const load = options.properties.some((one) => one.name?.getText() === "load");
      model.validated.push({ ...read, location: locationOf(property), load });
    }
  }
}

const CONFIG_SERVICE: ReadonlySet<string> = new Set(["ConfigService"]);

/**
 * The `K` of the `ConfigService<K>` a read is called on: from the type its receiver is declared
 * with when that names `@nestjs/config`'s `ConfigService`; otherwise from the checker's type of the
 * receiver, where only the default `K` is read (null: no `K` stated). Undefined when the receiver
 * is not a `ConfigService`, or its `K` is not read.
 */
function serviceType(types: TypeQueries, receiver: ts.Expression): ConfigType | null | undefined {
  const bare = unwrapped(receiver);
  const name = ts.isPropertyAccessExpression(bare) ? bare.name : bare;
  const symbol = types.symbolAt(name);
  const declaration = symbol === undefined ? undefined : types.declarationOf(symbol)?.node;
  const written =
    declaration !== undefined &&
    (ts.isPropertyDeclaration(declaration) ||
      ts.isParameter(declaration) ||
      ts.isVariableDeclaration(declaration))
      ? declaration.type
      : undefined;
  if (
    written !== undefined &&
    ts.isTypeReferenceNode(written) &&
    isFrom(types, written.typeName, "@nestjs/config", CONFIG_SERVICE) !== undefined
  ) {
    const argument = written.typeArguments?.[0];
    return argument === undefined ? null : (configType(types, argument) ?? undefined);
  }
  const base = types.genericBaseOf(bare, "@nestjs/config", CONFIG_SERVICE);
  if (base === undefined) return undefined;
  const [argument] = base.typeArguments;
  return argument?.kind === "other" && argument.text === declaredDefault(types) ? null : undefined;
}

/** The default `K` that `@nestjs/config` declares for `ConfigService<K>`, as the checker prints it. */
function declaredDefault(types: TypeQueries): string | undefined {
  const found = types.exportedClassOf("@nestjs/config", "ConfigService")?.node;
  const fallback =
    found !== undefined && ts.isClassDeclaration(found)
      ? found.typeParameters?.[0]?.default
      : undefined;
  return fallback === undefined ? undefined : types.typeTextOf(fallback);
}

/** `config.get("KEY")` or `getOrThrow`, read; undefined for any other call. */
export function configReadOf(types: TypeQueries, call: ts.CallExpression): ConfigRead | undefined {
  const callee = call.expression;
  if (!ts.isPropertyAccessExpression(callee)) return undefined;
  if (isFrom(types, callee.name, "@nestjs/config", READS) === undefined) return undefined;
  const [first] = call.arguments;
  if (first === undefined) return undefined;
  const service = serviceType(types, callee.expression);
  if (service === undefined) return undefined;
  const typeArgument = call.typeArguments?.[0];
  return {
    location: locationOf(call),
    keyLocation: locationOf(first),
    key: literalText(first) ?? null,
    written: oneLine(call).replace(/^this\./, ""),
    callText: `${callee.name.text}${typeArgument === undefined ? "" : `<${oneLine(typeArgument)}>`}(${oneLine(first)})`,
    typeArgument: typeArgument === undefined ? null : types.typeTextOf(typeArgument),
    typeArgumentWritten: typeArgument === undefined ? null : oneLine(typeArgument),
    typeArgumentOpen: typeArgument !== undefined && types.isOpenType(typeArgument),
    service,
    typed: call.arguments.length > 1,
    defaultType: defaultTypeOf(types, call.arguments[1]),
    defaultOpen: call.arguments[1] !== undefined && types.isOpenType(unwrapped(call.arguments[1])),
  };
}

const CONFIG_CALLS: ReadonlySet<string> = new Set(["forRoot", "forRootAsync", "registerAs"]);

/** Whether a node lies in the config: a `validate` function, or `forRoot(…)` or `registerAs(…)`. */
function inConfig(node: ts.Node): boolean {
  for (let at = node.parent; !ts.isSourceFile(at); at = at.parent) {
    if (ts.isCallExpression(at)) {
      const callee = at.expression;
      const name = ts.isPropertyAccessExpression(callee)
        ? callee.name.text
        : ts.isIdentifier(callee)
          ? callee.text
          : "";
      if (CONFIG_CALLS.has(name)) return true;
    }
    if (
      (ts.isFunctionDeclaration(at) || ts.isMethodDeclaration(at)) &&
      at.name?.getText() === "validate"
    ) {
      return true;
    }
    if (
      ts.isVariableDeclaration(at) &&
      at.name.getText() === "validate" &&
      at.initializer !== undefined
    ) {
      return true;
    }
  }
  return false;
}

/** `process.env.PORT` or `process.env["PORT"]` outside the config. */
export function envReadOf(
  types: TypeQueries,
  node: ts.Node,
): { written: string; location: Location } | undefined {
  if (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) {
    return undefined;
  }
  // `process.env` itself, used whole (`const { PORT } = process.env`, `{ ...process.env }`).
  if (
    isProcessEnv(types, node) &&
    !(
      (ts.isPropertyAccessExpression(node.parent) || ts.isElementAccessExpression(node.parent)) &&
      node.parent.expression === node
    ) &&
    !inConfig(node)
  ) {
    return { written: oneLine(node.parent), location: locationOf(node.parent) };
  }
  if (!isProcessEnv(types, node.expression) || inConfig(node)) return undefined;
  return { written: oneLine(node), location: locationOf(node) };
}

/**
 * `process.env`: the `env` property of Node's `process`, resolved to the platform's declarations,
 * so a project's own `process` or `env` is not it.
 */
function isProcessEnv(types: TypeQueries, node: ts.Node): node is ts.PropertyAccessExpression {
  return (
    ts.isPropertyAccessExpression(node) &&
    node.name.text === "env" &&
    ts.isIdentifier(node.expression) &&
    types.isPlatformName(node.expression) &&
    types.isPlatformName(node.name)
  );
}

/**
 * The type of `get("KEY", value)`'s default as a reader names it (`"3000"` is a `string`); null
 * with no default, or with options (`{ infer: true }`).
 */
function defaultTypeOf(types: TypeQueries, node: ts.Expression | undefined): string | null {
  if (node === undefined) return null;
  const bare = unwrapped(node);
  if (
    ts.isObjectLiteralExpression(bare) &&
    bare.properties.some((one) => one.name?.getText() === "infer")
  ) {
    return null;
  }
  if (ts.isStringLiteral(bare) || ts.isNoSubstitutionTemplateLiteral(bare)) return "string";
  if (ts.isNumericLiteral(bare)) return "number";
  if (bare.kind === ts.SyntaxKind.TrueKeyword || bare.kind === ts.SyntaxKind.FalseKeyword) {
    return "boolean";
  }
  return types.typeTextOf(bare);
}
