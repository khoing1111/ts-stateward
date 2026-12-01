// Reads a DTO class into what each property accepts (model.ts): its class-validator decorators,
// its class-transformer conversions, its declared type, and the properties it gets through
// `extends` and the mapped types of `@nestjs/mapped-types` and `@nestjs/swagger`.
import ts from "@stateward/core/typescript";
import { packageVersionOf, versionSatisfies } from "@stateward/core";
import type { Location, MetadataType, PackageVersionRead, TypeQueries } from "@stateward/core";
import {
  CLASS_VALIDATOR,
  CUSTOM_VALIDATION,
  MAPPED_TYPE_PACKAGES,
  MAPPED_TYPES,
  MAPPED_TYPES_STATED,
  NOT_VALIDATING,
  PARTIAL_TYPE_NULL,
  REJECTS_STRING,
  statedFor,
} from "./facts.js";
import type { MappedKind, ValidatorAccepts } from "./facts.js";
import {
  calleeName,
  constValue,
  declaredAs,
  decoratorCall,
  isFrom,
  literalText,
  oneLine,
  originOf,
  unwrapped,
} from "./nest.js";
import type {
  Atom,
  Conversion,
  Declared,
  DtoClass,
  DtoField,
  Metadata,
  Unread,
  Validator,
} from "./model.js";
import { ANY, DEFINED, unionOf, withArrays } from "./accepted.js";

function locationOf(node: ts.Node): Location {
  return { file: node.getSourceFile().fileName, start: node.getStart(), end: node.getEnd() };
}

export function metadataOf(
  types: TypeQueries,
  node: ts.ParameterDeclaration | ts.PropertyDeclaration,
): Metadata {
  const found = types.metadataTypeOf(node);
  if (found.kind === "not-emitted") return { kind: "not-emitted" };
  return {
    kind: "emitted",
    type: metadataName(found.type),
    withoutNullish: metadataName(found.withoutNullish),
    isClass: found.type.kind === "class",
  };
}

function metadataName(type: MetadataType): string {
  switch (type.kind) {
    case "global":
      return type.name;
    case "undefined":
      return "undefined";
    case "class":
      return type.name;
    case "unresolved":
      return "Object";
    default: {
      const unreachable: never = type;
      return unreachable;
    }
  }
}

const STRING: Atom = { kind: "string" };
const BOOLEAN: Atom = { kind: "boolean" };
const NULL: Atom = { kind: "null" };
const UNDEFINED: Atom = { kind: "undefined" };
const EMPTY_STRING: Atom = { kind: "literal", value: "", label: '""' };

/** What a decorator adds to a property. */
type Read = { validators: Validator[]; conversions: Conversion[] };

const NOTHING: Read = { validators: [], conversions: [] };

function written(decorator: ts.Node): string {
  const text = oneLine(decorator);
  return text.startsWith("@") ? text : `@${text}`;
}

/** An object literal argument's `name` property, when it is `true` or `false`. */
function booleanOption(call: ts.CallExpression | undefined, name: string): boolean | undefined {
  for (const argument of call?.arguments ?? []) {
    const bare = unwrapped(argument);
    if (!ts.isObjectLiteralExpression(bare)) continue;
    for (const property of bare.properties) {
      if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name)) continue;
      if (property.name.text !== name) continue;
      const value = unwrapped(property.initializer);
      if (value.kind === ts.SyntaxKind.TrueKeyword) return true;
      if (value.kind === ts.SyntaxKind.FalseKeyword) return false;
    }
  }
  return undefined;
}

function literalAtom(literal: {
  value: string | number | boolean | null | undefined;
  label: string;
}): Atom {
  const { value, label } = literal;
  if (value === null) return NULL;
  if (value === undefined) return UNDEFINED;
  return { kind: "literal", value, label };
}

/** `true` and `false` together are `boolean`. */
function withBooleans(atoms: readonly Atom[]): Atom[] {
  const isTrue = atoms.some((atom) => atom.kind === "literal" && atom.value === true);
  const isFalse = atoms.some((atom) => atom.kind === "literal" && atom.value === false);
  if (!isTrue || !isFalse) return [...atoms];
  return unionOf(
    atoms.filter((atom) => atom.kind !== "literal" || typeof atom.value !== "boolean"),
    [BOOLEAN],
  );
}

/** The literal one expression is (`"paid"`, `2`, `Role.Admin`), or undefined. */
function oneLiteral(types: TypeQueries, node: ts.Node): Atom | undefined {
  const found = types.literalsOf(node);
  if (found === "not-finite" || found.length !== 1) return undefined;
  const [only] = found;
  return only === undefined ? undefined : literalAtom(only);
}

/** The members of an enum the project declares, as values and as the code names them. */
type EnumRead = { name: string; values: Atom[]; numeric: boolean; members: string[] };

function enumOf(types: TypeQueries, node: ts.Node): EnumRead | undefined {
  const found = declaredAs(types, node);
  if (found.kind !== "own" || !ts.isEnumDeclaration(found.node)) return undefined;
  const values: Atom[] = [];
  const members: string[] = [];
  for (const member of found.node.members) {
    const atom = oneLiteral(types, member.name);
    if (atom === undefined) return undefined;
    values.push(atom);
    members.push(member.name.getText());
  }
  return {
    name: found.node.name.text,
    values,
    numeric: values.some((atom) => atom.kind === "literal" && typeof atom.value === "number"),
    members,
  };
}

/** The keyword types, as values. */
const KEYWORDS: ReadonlyMap<ts.SyntaxKind, Atom[]> = new Map([
  [ts.SyntaxKind.StringKeyword, [STRING]],
  [ts.SyntaxKind.NumberKeyword, [{ kind: "number", finite: false }]],
  [ts.SyntaxKind.BooleanKeyword, [BOOLEAN]],
  [ts.SyntaxKind.UndefinedKeyword, [UNDEFINED]],
  [ts.SyntaxKind.VoidKeyword, [UNDEFINED]],
  [ts.SyntaxKind.ObjectKeyword, [{ kind: "object" }]],
  [ts.SyntaxKind.AnyKeyword, [ANY]],
  [ts.SyntaxKind.UnknownKeyword, [ANY]],
]);

/** How many type aliases and element types deep a declared type is read. */
const TYPE_LIMIT = 6;

/** Whether reading a type went past `TYPE_LIMIT`: what is past it is not read. */
type Reach = { exceeded: boolean };

/**
 * The values a type node names, as atoms; `any` where the pack does not know them, and where it
 * goes past `TYPE_LIMIT` (then `reach.exceeded` is set, so the caller says "not checked").
 */
function atomsOfTypeNode(
  types: TypeQueries,
  node: ts.TypeNode,
  depth: number,
  reach: Reach,
): Atom[] {
  if (depth > TYPE_LIMIT) {
    reach.exceeded = true;
    return [ANY];
  }
  if (ts.isParenthesizedTypeNode(node)) return atomsOfTypeNode(types, node.type, depth, reach);
  if (ts.isUnionTypeNode(node)) {
    return withBooleans(
      node.types.reduce<Atom[]>(
        (all, member) => unionOf(all, atomsOfTypeNode(types, member, depth, reach)),
        [],
      ),
    );
  }
  const keyword = KEYWORDS.get(node.kind);
  if (keyword !== undefined) return keyword;
  if (ts.isLiteralTypeNode(node)) {
    if (node.literal.kind === ts.SyntaxKind.NullKeyword) return [NULL];
    const found = types.literalsOf(node);
    return found === "not-finite" ? [ANY] : withBooleans(found.map(literalAtom));
  }
  if (ts.isArrayTypeNode(node)) {
    return [{ kind: "array", items: atomsOfTypeNode(types, node.elementType, depth + 1, reach) }];
  }
  if (ts.isTypeOperatorNode(node) && node.operator === ts.SyntaxKind.ReadonlyKeyword) {
    return atomsOfTypeNode(types, node.type, depth, reach);
  }
  if (ts.isTupleTypeNode(node)) return [{ kind: "array", items: [ANY] }];
  if (ts.isTypeLiteralNode(node) || ts.isFunctionTypeNode(node) || ts.isMappedTypeNode(node)) {
    return [{ kind: "object" }];
  }
  if (ts.isIntersectionTypeNode(node)) {
    // A branded primitive (`string & { __brand: "Id" }`) is that primitive.
    const primitive = node.types.find(
      (member) =>
        member.kind === ts.SyntaxKind.StringKeyword ||
        member.kind === ts.SyntaxKind.NumberKeyword ||
        member.kind === ts.SyntaxKind.BooleanKeyword,
    );
    return primitive === undefined
      ? [{ kind: "object" }]
      : atomsOfTypeNode(types, primitive, depth + 1, reach);
  }
  if (ts.isTypeReferenceNode(node)) return atomsOfReference(types, node, depth, reach);
  return [ANY];
}

function atomsOfReference(
  types: TypeQueries,
  node: ts.TypeReferenceNode,
  depth: number,
  reach: Reach,
): Atom[] {
  const name = node.typeName.getText();
  const item = node.typeArguments?.[0];
  if (
    (name === "Array" || name === "ReadonlyArray") &&
    item !== undefined &&
    types.isPlatformName(node.typeName)
  ) {
    return [{ kind: "array", items: atomsOfTypeNode(types, item, depth + 1, reach) }];
  }
  const found = declaredAs(types, node.typeName);
  if (found.kind === "own") {
    if (ts.isClassDeclaration(found.node)) return [{ kind: "class", name }];
    if (ts.isEnumDeclaration(found.node) || ts.isEnumMember(found.node)) {
      const literals = types.literalsOf(node);
      return literals === "not-finite" ? [ANY] : literals.map(literalAtom);
    }
    if (ts.isTypeAliasDeclaration(found.node)) {
      return found.node.typeParameters === undefined
        ? atomsOfTypeNode(types, found.node.type, depth + 1, reach)
        : [ANY];
    }
    if (ts.isInterfaceDeclaration(found.node)) return [{ kind: "object" }];
    return [ANY];
  }
  if (name === "Date" && types.isPlatformName(node.typeName)) return [{ kind: "date" }];
  const origin = originOf(types, node.typeName);
  // A global or library object type (`Record<string, string>`, `Map`): an object.
  return origin.kind === "unknown" ? [ANY] : [{ kind: "object" }];
}

/** A property's declared type, as values. */
function declaredOf(types: TypeQueries, property: ts.PropertyDeclaration, reach: Reach): Declared {
  const written = property.type;
  const text = written === undefined ? "unknown" : oneLine(written);
  const optional = property.questionToken === undefined ? [] : [UNDEFINED];
  const literals = types.literalsOf(property.name);
  const atoms =
    literals !== "not-finite" && literals.length > 0
      ? withBooleans(literals.map(literalAtom))
      : written === undefined
        ? [ANY]
        : atomsOfTypeNode(types, written, 0, reach);
  let named = written;
  while (named !== undefined && ts.isParenthesizedTypeNode(named)) named = named.type;
  if (named !== undefined && ts.isUnionTypeNode(named)) {
    const rest = named.types.filter(
      (member) =>
        member.kind !== ts.SyntaxKind.UndefinedKeyword &&
        !(ts.isLiteralTypeNode(member) && member.literal.kind === ts.SyntaxKind.NullKeyword),
    );
    named = rest.length === 1 ? rest[0] : named;
  }
  const found =
    named !== undefined && ts.isTypeReferenceNode(named)
      ? enumOf(types, named.typeName)
      : undefined;
  return {
    text,
    atoms: unionOf(atoms, optional),
    enum:
      found === undefined
        ? null
        : { name: found.name, numeric: found.numeric, members: found.members },
    shapes: named !== undefined && ts.isUnionTypeNode(named) ? shapesOf(types, named) : null,
    record: recordOf(types, named),
  };
}

/**
 * `Record<string, X>` or `{ [key: string]: X }`, as written, and whether `X` is `unknown` or
 * `any`; null for any other type.
 */
export function recordOf(types: TypeQueries, written: ts.TypeNode | undefined): Declared["record"] {
  if (written === undefined) return null;
  if (ts.isTypeReferenceNode(written) && oneLine(written.typeName) === "Record") {
    if (declaredAs(types, written.typeName).kind === "own") return null;
    const value = written.typeArguments?.[1];
    return { text: oneLine(written), unknownValues: value !== undefined && isUnknown(value) };
  }
  if (
    ts.isTypeLiteralNode(written) &&
    written.members.length > 0 &&
    written.members.every(ts.isIndexSignatureDeclaration)
  ) {
    return {
      text: oneLine(written),
      unknownValues: written.members.every(
        (member) => ts.isIndexSignatureDeclaration(member) && isUnknown(member.type),
      ),
    };
  }
  return null;
}

/** `unknown` or `any`, as written. */
function isUnknown(node: ts.TypeNode): boolean {
  return node.kind === ts.SyntaxKind.UnknownKeyword || node.kind === ts.SyntaxKind.AnyKeyword;
}

/** Whether a type node names an object shape: a class, an interface, an object type. */
function isShape(types: TypeQueries, node: ts.TypeNode): boolean {
  if (ts.isTypeLiteralNode(node)) return true;
  if (!ts.isTypeReferenceNode(node)) return false;
  const found = declaredAs(types, node.typeName);
  if (found.kind !== "own") return false;
  return (
    ts.isClassDeclaration(found.node) ||
    ts.isInterfaceDeclaration(found.node) ||
    (ts.isTypeAliasDeclaration(found.node) && ts.isTypeLiteralNode(found.node.type))
  );
}

/** The members of a union of two or more object shapes, as written; null for any other union. */
function shapesOf(types: TypeQueries, node: ts.UnionTypeNode): string[] | null {
  const members = node.types.filter(
    (member) =>
      member.kind !== ts.SyntaxKind.UndefinedKeyword &&
      !(ts.isLiteralTypeNode(member) && member.literal.kind === ts.SyntaxKind.NullKeyword),
  );
  return members.length >= 2 && members.every((member) => isShape(types, member))
    ? members.map(oneLine)
    : null;
}

/** `"not checked: …"` for a decorator the pack cannot read, with what to write instead. */
function unreadValidator(
  written: string,
  message: string,
  at: ts.Node,
  hint = "write it with `registerDecorator` and a constraint whose `validate` is declared `(value: unknown): value is T`, or compose class-validator decorators with `applyDecorators`",
): Validator {
  return {
    kind: "unread",
    written,
    message: `not checked: what \`${written}\` accepts: ${message}`,
    hint,
    location: locationOf(at),
  };
}

function set(
  writtenText: string,
  atoms: Atom[],
  names: Atom[] = [],
  constraint: string | null = null,
  rejects: Atom[] = [],
): Validator {
  return { kind: "set", written: writtenText, atoms, names, rejects, constraint };
}

/** The values of `@IsIn([…])`: an array literal of literals, written or held by a `const`. */
function inValues(types: TypeQueries, argument: ts.Expression | undefined): Atom[] | undefined {
  if (argument === undefined) return undefined;
  const bare = unwrapped(argument);
  const array = ts.isArrayLiteralExpression(bare) ? bare : constValue(types, bare);
  if (array === undefined || !ts.isArrayLiteralExpression(array)) return undefined;
  const atoms: Atom[] = [];
  for (const element of array.elements) {
    const atom = oneLiteral(types, element);
    if (atom === undefined) return undefined;
    atoms.push(atom);
  }
  return atoms;
}

/** The project's class-validator version, read once per source file. */
const validatorVersions = new WeakMap<ts.SourceFile, PackageVersionRead>();

/** What the README of the project's class-validator says `name` accepts; or why that is not known. */
function readmeFor(
  name: string,
  at: ts.Node,
): { kind: "known"; accepts: ValidatorAccepts } | { kind: "unread"; reason: string } {
  const entry = Object.hasOwn(CLASS_VALIDATOR, name) ? CLASS_VALIDATOR[name] : undefined;
  if (entry === undefined) {
    return { kind: "unread", reason: "the class-validator README does not describe it" };
  }
  const file = at.getSourceFile();
  let read = validatorVersions.get(file);
  if (read === undefined) {
    read = packageVersionOf({ file: file.fileName }, "class-validator");
    validatorVersions.set(file, read);
  }
  const answer = versionSatisfies(read, entry.range);
  if (answer === true) return { kind: "known", accepts: entry.accepts };
  if (typeof answer === "object") return { kind: "unread", reason: answer.reason };
  const version = read.kind === "exact" ? read.version : read.kind === "range" ? read.range : "";
  return {
    kind: "unread",
    reason: `the class-validator README of \`${version}\` was not read`,
  };
}

/** A class-validator decorator, as the values it accepts, as its README describes them. */
function classValidator(
  types: TypeQueries,
  name: string,
  call: ts.CallExpression | undefined,
  text: string,
  at: ts.Node,
): Validator {
  const readme = readmeFor(name, at);
  if (readme.kind === "unread") {
    return unreadValidator(
      text,
      readme.reason,
      at,
      "check by hand what it accepts in the project's class-validator version",
    );
  }
  const each = booleanOption(call, "each") === true;
  const result = (atoms: Atom[], names: Atom[] = []): Validator =>
    set(text, each ? withArrays(atoms) : atoms, each ? withArrays(names) : names);
  const first = call?.arguments[0];
  switch (readme.accepts) {
    case "optional":
      return { kind: "optional", written: text, skips: "nullish", mapped: null };
    case "validate-if":
      return validateIf(text, first, at);
    case "nested":
      return { kind: "nested", written: text, type: null };
    case "custom":
      return first === undefined
        ? unreadValidator(text, "it names no constraint class", at)
        : constraintValidator(types, first, text, at);
    case "string":
      return result([STRING]);
    case "number":
      return result([{ kind: "number", finite: false }]);
    case "integer":
      return result([{ kind: "number", finite: true }]);
    case "string-or-number":
      return result([STRING, { kind: "number", finite: true }]);
    case "boolean":
      return result([BOOLEAN]);
    case "date":
      return result([{ kind: "date" }]);
    case "array":
      return set(text, [{ kind: "array", items: [ANY] }]);
    case "object":
      return result([{ kind: "object" }]);
    case "defined":
      return result(DEFINED);
    case "not-empty":
      // `""` as an item of an array is not modelled: with `each`, it is read as `@IsDefined`.
      return each ? result(DEFINED) : set(text, [...DEFINED], [], null, [EMPTY_STRING]);
    case "empty":
      return result([NULL, UNDEFINED, EMPTY_STRING]);
    case "any":
      return result([ANY]);
    case "in": {
      const values = inValues(types, first);
      return values === undefined
        ? unreadValidator(
            text,
            "its values are not an array literal of literals, or a `const` holding one",
            at,
          )
        : result(values);
    }
    case "equals": {
      const atom = first === undefined ? undefined : oneLiteral(types, first);
      return atom === undefined
        ? unreadValidator(text, "its value is not a literal", at)
        : result([atom]);
    }
    case "enum": {
      const found = first === undefined ? undefined : enumOf(types, unwrapped(first));
      if (found === undefined) {
        return unreadValidator(text, "its argument is not an enum the project declares", at);
      }
      // The README says "a valid enum"; whether that takes in the names a numeric enum also
      // maps to its values, it does not say.
      return found.numeric
        ? unreadValidator(
            text,
            "its README does not say whether a numeric enum's names pass",
            at,
            `use \`@IsIn([${found.members.map((member) => `${found.name}.${member}`).join(", ")}])\``,
          )
        : result(found.values);
    }
    case "instance": {
      const target = first === undefined ? undefined : unwrapped(first);
      return target !== undefined && ts.isIdentifier(target)
        ? result([{ kind: "class", name: target.text }])
        : unreadValidator(text, "its argument is not a class name", at);
    }
    default: {
      const unreachable: never = readme.accepts;
      return unreachable;
    }
  }
}

/** `@ValidateIf((_, value) => value !== undefined)`: skips only `undefined`; any other condition is not read. */
function validateIf(text: string, condition: ts.Expression | undefined, at: ts.Node): Validator {
  const fn = condition === undefined ? undefined : unwrapped(condition);
  if (fn !== undefined && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))) {
    const value = fn.parameters[1]?.name;
    const body = ts.isArrowFunction(fn) && !ts.isBlock(fn.body) ? unwrapped(fn.body) : undefined;
    if (
      value !== undefined &&
      ts.isIdentifier(value) &&
      body !== undefined &&
      ts.isBinaryExpression(body) &&
      body.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken
    ) {
      const sides = [unwrapped(body.left), unwrapped(body.right)];
      const readsValue = sides.some((side) => ts.isIdentifier(side) && side.text === value.text);
      const isUndefined = sides.some((side) => ts.isIdentifier(side) && side.text === "undefined");
      if (readsValue && isUndefined) {
        return { kind: "optional", written: text, skips: "undefined", mapped: null };
      }
    }
  }
  return {
    kind: "unread",
    written: text,
    message: `not checked: what \`${text}\` lets through: its condition is not \`value !== undefined\``,
    hint: "write the condition as `(_, value) => value !== undefined`",
    location: locationOf(at),
  };
}

/** The type a `validate` method or function states with `value is T`, as values. */
function predicateOf(
  types: TypeQueries,
  validate: ts.SignatureDeclaration | undefined,
): Atom[] | undefined {
  const declared = validate?.type;
  if (declared === undefined || !ts.isTypePredicateNode(declared) || declared.type === undefined) {
    return undefined;
  }
  const reach: Reach = { exceeded: false };
  const atoms = atomsOfTypeNode(types, declared.type, 0, reach);
  return reach.exceeded ? undefined : atoms;
}

/** Whether a class implements class-validator's constraint interface, read from its declaration. */
function implementsConstraint(types: TypeQueries, declaration: ts.ClassDeclaration): boolean {
  return (declaration.heritageClauses ?? []).some(
    (clause) =>
      clause.token === ts.SyntaxKind.ImplementsKeyword &&
      clause.types.some(
        (type) =>
          isFrom(
            types,
            type.expression,
            "class-validator",
            new Set([CUSTOM_VALIDATION.constraintInterface]),
          ) !== undefined,
      ),
  );
}

/**
 * A constraint: a project class that implements `ValidatorConstraintInterface`, or an object
 * literal with `validate`. Its `validate` states the values with a type predicate; without one the
 * property is "not checked" (`untyped-constraint`).
 */
function constraintValidator(
  types: TypeQueries,
  node: ts.Expression,
  text: string,
  at: ts.Node,
): Validator {
  const bare = unwrapped(node);
  let validate: ts.SignatureDeclaration | undefined;
  let name: string;
  if (ts.isObjectLiteralExpression(bare)) {
    name = "the constraint";
    for (const property of bare.properties) {
      if (property.name?.getText() !== "validate") continue;
      if (ts.isMethodDeclaration(property)) validate = property;
      if (ts.isPropertyAssignment(property)) {
        const value = unwrapped(property.initializer);
        if (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) validate = value;
      }
    }
  } else {
    const found = declaredAs(types, bare);
    if (found.kind !== "own" || !ts.isClassDeclaration(found.node)) {
      return unreadValidator(text, "its constraint is not a class of the project", at);
    }
    if (!implementsConstraint(types, found.node)) {
      return unreadValidator(
        text,
        `its constraint \`${oneLine(bare)}\` does not implement \`${CUSTOM_VALIDATION.constraintInterface}\` from class-validator`,
        at,
      );
    }
    name = `\`${found.node.name?.text ?? oneLine(bare)}\``;
    validate = found.node.members.find(
      (member): member is ts.MethodDeclaration =>
        ts.isMethodDeclaration(member) && member.name.getText() === "validate",
    );
  }
  const declared = validate?.type;
  if (declared === undefined || !ts.isTypePredicateNode(declared)) {
    return {
      kind: "untyped-constraint",
      written: text,
      constraint: name,
      location: locationOf(at),
    };
  }
  const atoms = predicateOf(types, validate);
  return atoms === undefined
    ? unreadValidator(
        text,
        "the type its constraint's `validate` states nests too deep to read",
        at,
      )
    : set(text, atoms, [], name);
}

const APPLY_DECORATORS: ReadonlySet<string> = new Set(["applyDecorators"]);
const PARTIAL: ReadonlySet<string> = new Set(["PartialType"]);

/** The function a project decorator name declares, or undefined when it is not one. */
function functionOf(node: ts.Node): ts.FunctionLikeDeclaration | undefined {
  if (ts.isFunctionDeclaration(node)) return node;
  if (ts.isVariableDeclaration(node) && node.initializer !== undefined) {
    const value = unwrapped(node.initializer);
    if (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) return value;
  }
  return undefined;
}

/** A decorator the project declares: what its `applyDecorators` or `registerDecorator` calls say. */
function ownDecorator(
  types: TypeQueries,
  declaration: ts.Node,
  text: string,
  at: ts.Node,
  depth: number,
): Read {
  const fn = functionOf(declaration);
  if (fn?.body === undefined) {
    return {
      validators: [unreadValidator(text, "its declaration is not a function stateward reads", at)],
      conversions: [],
    };
  }
  const validators: Validator[] = [];
  const conversions: Conversion[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const callee = calleeName(node.expression);
      if (isFrom(types, callee, "@nestjs/common", APPLY_DECORATORS) !== undefined) {
        for (const argument of node.arguments) {
          const inner = unwrapped(argument);
          const call = ts.isCallExpression(inner) ? inner : undefined;
          const read = decoratorRead(
            types,
            call?.expression ?? inner,
            call,
            written(inner),
            at,
            depth + 1,
          );
          validators.push(...read.validators);
          conversions.push(...read.conversions);
        }
        return;
      }
      if (isFrom(types, callee, "class-validator", CUSTOM_VALIDATION.registers) !== undefined) {
        validators.push(registered(types, node, text, at));
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(fn.body);
  return { validators, conversions };
}

/** `registerDecorator({ validator })` or `ValidateBy({ validator })`: the set its constraint states. */
function registered(
  types: TypeQueries,
  call: ts.CallExpression,
  text: string,
  at: ts.Node,
): Validator {
  const options = call.arguments[0] === undefined ? undefined : unwrapped(call.arguments[0]);
  const validator =
    options !== undefined && ts.isObjectLiteralExpression(options)
      ? options.properties.find(
          (property): property is ts.PropertyAssignment =>
            ts.isPropertyAssignment(property) && property.name.getText() === "validator",
        )
      : undefined;
  return validator === undefined
    ? unreadValidator(text, "its `validator` is not written where it is registered", at)
    : constraintValidator(types, validator.initializer, text, at);
}

const TRANSFORMER: ReadonlySet<string> = new Set(["Type", "Transform"]);

/** One decorator (or a decorator in `applyDecorators`): the validators and conversions it adds. */
function decoratorRead(
  types: TypeQueries,
  expression: ts.Expression,
  call: ts.CallExpression | undefined,
  text: string,
  at: ts.Node,
  depth: number,
): Read {
  const callee = calleeName(expression);
  const origin = originOf(types, callee);
  switch (origin.kind) {
    case "package": {
      if (origin.package === "class-validator") {
        return {
          validators: [classValidator(types, origin.name, call, text, at)],
          conversions: [],
        };
      }
      if (origin.package === "class-transformer") {
        return TRANSFORMER.has(origin.name)
          ? { validators: [], conversions: [conversionOf(types, origin.name, call)] }
          : NOTHING;
      }
      if (NOT_VALIDATING.packages.has(origin.package)) {
        const stated = statedFor(NOT_VALIDATING.stated, at.getSourceFile().fileName);
        return stated.kind === "known"
          ? NOTHING
          : {
              validators: [
                unreadValidator(
                  text,
                  stated.reason,
                  at,
                  stated.hint ?? "check it by hand for this version of `@nestjs/common`",
                ),
              ],
              conversions: [],
            };
      }
      return {
        validators: [
          unreadValidator(
            text,
            `it is declared in \`${origin.package}\`, whose validators stateward does not read`,
            at,
          ),
        ],
        conversions: [],
      };
    }
    case "own":
      return depth > 3
        ? {
            validators: [unreadValidator(text, "its decorators nest too deep to follow", at)],
            conversions: [],
          }
        : ownDecorator(types, origin.node, text, at, depth);
    case "unknown":
      return {
        validators: [unreadValidator(text, "its declaration is not found", at)],
        conversions: [],
      };
    default: {
      const unreachable: never = origin;
      return unreachable;
    }
  }
}

/** `@Type(() => X)` or `@Transform(fn)`. */
function conversionOf(
  types: TypeQueries,
  name: string,
  call: ts.CallExpression | undefined,
): Conversion {
  const first = call?.arguments[0] === undefined ? undefined : unwrapped(call.arguments[0]);
  const fn =
    first !== undefined && (ts.isArrowFunction(first) || ts.isFunctionExpression(first))
      ? first
      : undefined;
  if (name === "Type") {
    const body = fn !== undefined && !ts.isBlock(fn.body) ? unwrapped(fn.body) : undefined;
    const to = body !== undefined && ts.isIdentifier(body) ? body.text : "unknown";
    return {
      kind: "type",
      to,
      platform:
        body !== undefined && ts.isIdentifier(body) && types.isPlatformName(body)
          ? platformConversion(to)
          : null,
      subTypes: subTypesOf(call?.arguments[1]),
    };
  }
  const returns = fn === undefined ? null : returnTextOf(types, fn);
  const parameter = fn?.parameters[0]?.name;
  // `({ obj, key }) => …` reads the request's value; `({ value }) => …` gets it after implicit conversion.
  const readsRaw =
    parameter !== undefined &&
    (ts.isIdentifier(parameter) ||
      (ts.isObjectBindingPattern(parameter) &&
        parameter.elements.some(
          (element) => (element.propertyName ?? element.name).getText() === "obj",
        )));
  return { kind: "transform", returns, readsRaw };
}

/** The property of an object literal named `name`. */
function propertyNamed(node: ts.Expression | undefined, name: string): ts.Expression | undefined {
  const bare = node === undefined ? undefined : unwrapped(node);
  if (bare === undefined || !ts.isObjectLiteralExpression(bare)) return undefined;
  for (const property of bare.properties) {
    if (ts.isPropertyAssignment(property) && property.name.getText() === name) {
      return unwrapped(property.initializer);
    }
  }
  return undefined;
}

/** `{ discriminator: { subTypes: [{ value: CardPayment, name: "card" }] } }`: the classes named. */
function subTypesOf(options: ts.Expression | undefined): string[] {
  const list = propertyNamed(propertyNamed(options, "discriminator"), "subTypes");
  if (list === undefined || !ts.isArrayLiteralExpression(list)) return [];
  return list.elements.flatMap((element) => {
    const value = propertyNamed(element, "value");
    return value !== undefined && ts.isIdentifier(value) ? [value.text] : [];
  });
}

/** What a `@Transform` callback returns, as TypeScript prints it; null for `any`. */
function returnTextOf(
  types: TypeQueries,
  fn: ts.ArrowFunction | ts.FunctionExpression,
): string | null {
  const texts = new Set<string>();
  const open: ts.Expression[] = [];
  const add = (expression: ts.Expression): void => {
    if (types.isOpenType(expression)) open.push(expression);
    texts.add(types.typeTextOf(expression));
  };
  if (!ts.isBlock(fn.body)) {
    add(fn.body);
  } else {
    const visit = (node: ts.Node): void => {
      if (ts.isReturnStatement(node) && node.expression !== undefined) {
        add(node.expression);
      }
      if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit);
    };
    visit(fn.body);
  }
  if (texts.size === 0 || open.length > 0) return null;
  return [...texts].sort().join(" | ");
}

/** Which of the conversions the pack reads a platform name is, by the name the platform gives it. */
function platformConversion(name: string): "Date" | "Number" | "Boolean" | null {
  return name === "Date" || name === "Number" || name === "Boolean" ? name : null;
}

/** `@Type(() => Number)`, `@Type(() => Boolean)` or `@Transform(…)`: slice 1's conversion check. */
function convertsNumberOrBoolean(conversions: readonly Conversion[]): boolean {
  return conversions.some(
    (conversion) =>
      conversion.kind === "transform" ||
      conversion.platform === "Number" ||
      conversion.platform === "Boolean",
  );
}

/** Whether a decorator is one of class-validator's that its README says accepts no string. */
function rejectsAString(types: TypeQueries, expression: ts.Expression): boolean {
  const callee = calleeName(expression);
  const origin = originOf(types, callee);
  if (origin.kind !== "package" || origin.package !== "class-validator") return false;
  const readme = readmeFor(origin.name, callee);
  return readme.kind === "known" && REJECTS_STRING.has(readme.accepts);
}

/** One property of a class, read. */
function fieldOf(
  types: TypeQueries,
  property: ts.PropertyDeclaration,
  name: ts.Identifier,
  seen: ReadonlySet<ts.Node>,
): DtoField {
  const metadata = metadataOf(types, property);
  const validators: Validator[] = [];
  const conversions: Conversion[] = [];
  let rejectsString: string | null = null;
  for (const decorator of ts.getDecorators(property) ?? []) {
    const call = decoratorCall(decorator);
    const text = written(decorator);
    const read = decoratorRead(
      types,
      call?.expression ?? decorator.expression,
      call,
      text,
      decorator,
      0,
    );
    validators.push(...read.validators);
    conversions.push(...read.conversions);
    if (rejectsString === null && rejectsAString(types, call?.expression ?? decorator.expression)) {
      rejectsString = oneLine(decorator);
    }
  }
  const reach: Reach = { exceeded: false };
  const declared = declaredOf(types, property, reach);
  if (reach.exceeded) {
    validators.push({
      kind: "unread",
      written: declared.text,
      message: `not checked: what \`${name.text}\` accepts: stateward reads a declared type up to ${String(TYPE_LIMIT)} levels deep`,
      hint: "name the type's parts with fewer aliases between them",
      location: locationOf(property.type ?? property),
    });
  }
  const typed = conversions.find(
    (conversion): conversion is Extract<Conversion, { kind: "type" }> => conversion.kind === "type",
  );
  const nestedValidators = validators.map((validator) =>
    validator.kind === "nested" ? { ...validator, type: typed?.to ?? null } : validator,
  );
  const nestedName = nestedValidators.some((validator) => validator.kind === "nested")
    ? (typed?.to ?? classNameOf(declared.atoms))
    : undefined;
  return {
    name: name.text,
    location: locationOf(name),
    type: metadata.kind === "emitted" ? metadata.withoutNullish : "Object",
    metadataArray: metadata.kind === "emitted" && metadata.withoutNullish === "Array",
    rejectsString,
    converted: convertsNumberOrBoolean(conversions),
    declared,
    validators: nestedValidators,
    conversions,
    transformAfterType: transformOrder(conversions),
    nested: nestedName === undefined ? null : nestedClass(types, property, nestedName, seen),
  };
}

/**
 * Whether a property's `@Transform` runs after its `@Type`, when it has both: the class-transformer
 * README does not say, so it is not known.
 */
function transformOrder(conversions: readonly Conversion[]): DtoField["transformAfterType"] {
  if (
    !conversions.some((one) => one.kind === "type") ||
    !conversions.some((one) => one.kind === "transform")
  ) {
    return null;
  }
  return {
    kind: "unread",
    reason: "class-transformer's README does not give the order of `@Transform` and `@Type`",
    hint: "convert in `@Transform` alone, from the request's value in `obj[key]`",
  };
}

/** The class a declared type names, alone or as the items of an array. */
function classNameOf(atoms: readonly Atom[]): string | undefined {
  for (const atom of atoms) {
    if (atom.kind === "class") return atom.name;
    if (atom.kind === "array") {
      const inner = classNameOf(atom.items);
      if (inner !== undefined) return inner;
    }
  }
  return undefined;
}

/** The class a nested property is validated as, found by its name from the property's file. */
function nestedClass(
  types: TypeQueries,
  property: ts.PropertyDeclaration,
  name: string,
  seen: ReadonlySet<ts.Node>,
): DtoClass | null {
  let found: ts.ClassDeclaration | undefined;
  const visit = (node: ts.Node): void => {
    if (found !== undefined) return;
    if (ts.isIdentifier(node) && node.text === name) {
      const declared = declaredAs(types, node);
      if (declared.kind === "own" && ts.isClassDeclaration(declared.node)) found = declared.node;
      return;
    }
    ts.forEachChild(node, visit);
  };
  for (const decorator of ts.getDecorators(property) ?? []) visit(decorator);
  if (found === undefined && property.type !== undefined) visit(property.type);
  if (found === undefined || seen.has(found)) return null;
  return dtoClass(types, found, seen);
}

/** The fields a mapped type or base class gives, read from its `extends` expression. */
type Inherited = { fields: DtoField[]; unread: Unread[] };

/** A mapped type of a package whose docs describe it, by what it makes of its classes. */
function mappedKind(types: TypeQueries, callee: ts.Node): MappedKind | undefined {
  const found = declaredAs(types, callee);
  if (found.kind !== "package" || !MAPPED_TYPE_PACKAGES.includes(found.package)) return undefined;
  return Object.hasOwn(MAPPED_TYPES, found.name) ? MAPPED_TYPES[found.name] : undefined;
}

function unreadBase(node: ts.Node, message: string, hint: string): Inherited {
  return {
    fields: [],
    unread: [{ message: `not checked: ${message}`, hint, location: locationOf(node) }],
  };
}

/** The keys of `PickType(A, ["a", "b"] as const)`, or undefined when they are not literals. */
function keysOf(
  types: TypeQueries,
  node: ts.Expression | undefined,
): ReadonlySet<string> | undefined {
  if (node === undefined) return undefined;
  const bare = unwrapped(node);
  const array = ts.isArrayLiteralExpression(bare) ? bare : constValue(types, bare);
  if (array === undefined || !ts.isArrayLiteralExpression(array)) return undefined;
  const keys = new Set<string>();
  for (const element of array.elements) {
    const key = literalText(unwrapped(element));
    if (key === undefined) return undefined;
    keys.add(key);
  }
  return keys;
}

/**
 * `PartialType(A)`: every field with a validator becomes optional, and its type `undefined`. It
 * skips `null` too where the docs say so (`PARTIAL_TYPE_NULL`).
 */
function partial(fields: readonly DtoField[], skips: "nullish" | "undefined"): DtoField[] {
  return fields.map((field) => {
    if (field.validators.length === 0) return field;
    const optional: Validator = {
      kind: "optional",
      written: "PartialType",
      skips,
      mapped: { skipNullOption: "read" },
    };
    return {
      ...field,
      declared: { ...field.declared, atoms: unionOf(field.declared.atoms, [UNDEFINED]) },
      validators: [...field.validators, optional],
    };
  });
}

function inherited(types: TypeQueries, node: ts.Expression, seen: ReadonlySet<ts.Node>): Inherited {
  const bare = unwrapped(node);
  if (ts.isCallExpression(bare)) {
    const kind = mappedKind(types, calleeName(bare.expression));
    const [first, second] = bare.arguments;
    if (kind === undefined || first === undefined) {
      return unreadBase(
        bare,
        `the properties the class gets from \`${oneLine(bare.expression)}(…)\`: it is not a mapped type stateward reads`,
        "extend the DTO class itself, or `PartialType`, `PickType`, `OmitType` or `IntersectionType` of it",
      );
    }
    const name = oneLine(calleeName(bare.expression));
    const file = bare.getSourceFile().fileName;
    const stated = statedFor(MAPPED_TYPES_STATED, file);
    if (stated.kind === "unread") {
      return unreadBase(
        bare,
        `${MAPPED_TYPES_STATED.what} \`${name}\`: ${stated.reason}`,
        stated.hint ?? "install `@nestjs/common`",
      );
    }
    if (kind === "intersection") {
      return bare.arguments
        .map((argument) => inherited(types, argument, seen))
        .reduce<Inherited>(
          (all, one) => ({
            fields: [...all.fields, ...one.fields],
            unread: [...all.unread, ...one.unread],
          }),
          { fields: [], unread: [] },
        );
    }
    const base = inherited(types, first, seen);
    if (kind === "partial") {
      const nulls =
        isFrom(types, calleeName(bare.expression), "@nestjs/mapped-types", PARTIAL) !== undefined
          ? statedFor(PARTIAL_TYPE_NULL, file)
          : undefined;
      if (nulls?.kind === "known") {
        const skipsNull = booleanOption(bare, "skipNullProperties") !== false;
        return { ...base, fields: partial(base.fields, skipsNull ? "nullish" : "undefined") };
      }
      // The properties are optional; whether `null` is validated, the docs do not say.
      const why =
        nulls === undefined
          ? {
              reason: "the `@nestjs/swagger` docs do not say",
              hint: "check by hand whether it validates `null`",
            }
          : {
              reason: nulls.reason,
              hint: nulls.hint ?? "check by hand whether it validates `null`",
            };
      return {
        fields: partial(base.fields, "undefined"),
        unread: [
          ...base.unread,
          {
            message: `not checked: ${PARTIAL_TYPE_NULL.what}: ${why.reason}`,
            hint: why.hint,
            location: locationOf(bare),
          },
        ],
      };
    }
    const keys = keysOf(types, second);
    if (keys === undefined) {
      return unreadBase(
        second ?? bare,
        `which properties \`${name}\` keeps: its keys are not an array of string literals`,
        "write the keys as an array literal of strings, or a `const` holding one",
      );
    }
    const keep = kind === "pick";
    return { ...base, fields: base.fields.filter((field) => keys.has(field.name) === keep) };
  }
  const found = declaredAs(types, bare);
  if (found.kind === "own" && ts.isClassDeclaration(found.node)) {
    if (seen.has(found.node)) return { fields: [], unread: [] };
    const base = dtoClass(types, found.node, seen);
    return { fields: base.fields, unread: base.unread };
  }
  return unreadBase(
    bare,
    `the properties the class inherits from \`${oneLine(bare)}\`: it is not a class the project declares`,
    "extend a DTO class of the project, or declare the properties in the class",
  );
}

/** A DTO class: its own properties, after those it inherits (an own property with the same name adds to it). */
export function dtoClass(
  types: TypeQueries,
  declaration: ts.ClassDeclaration,
  seen: ReadonlySet<ts.Node> = new Set(),
): DtoClass {
  const inside = new Set(seen).add(declaration);
  const bases = (declaration.heritageClauses ?? [])
    .filter((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)
    .flatMap((clause) => clause.types)
    .map((written) => inherited(types, written.expression, inside));
  const fields = bases.flatMap((base) => base.fields);
  for (const member of declaration.members) {
    if (!ts.isPropertyDeclaration(member) || !ts.isIdentifier(member.name)) continue;
    if (member.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword))
      continue;
    const field = fieldOf(types, member, member.name, inside);
    const index = fields.findIndex((one) => one.name === field.name);
    if (index === -1) {
      fields.push(field);
    } else {
      // class-validator runs a base class's validators on the property too.
      const base = fields[index];
      fields[index] =
        base === undefined
          ? field
          : { ...field, validators: [...base.validators, ...field.validators] };
    }
  }
  return {
    name: declaration.name?.text ?? "the class",
    location: locationOf(declaration.name ?? declaration),
    fields,
    unread: bases.flatMap((base) => base.unread),
  };
}
