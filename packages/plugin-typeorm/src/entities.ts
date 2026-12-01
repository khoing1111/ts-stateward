// What an entity class says about unique columns: its primary key, `unique: true` columns, and
// unique indexes and constraints, read from its decorators and those of the classes it extends.
import ts from "@stateward/core/typescript";
import type { FileContext } from "@stateward/core";
import {
  calleeName,
  declaredAs,
  literalText,
  objectLiteralOf,
  propertyOf,
  unwrapped,
} from "./typeorm.js";

export type Entity = {
  name: string;
  /** The primary key's properties, in declaration order. */
  primary: string[];
  /** Each set of properties whose values together are unique, the primary key first. */
  unique: string[][];
  /** Each column's property, and its database name when the options give one. */
  columns: Map<string, string | undefined>;
  /**
   * The foreign key column of each `@OneToOne` with `@JoinColumn` (the owner side), by relation
   * property: `@JoinColumn({ name })`, else TypeORM's default `<property>Id`. TypeORM creates a
   * unique constraint on it.
   */
  joinColumns: Map<string, string>;
};

export type EntityRead = { kind: "read"; entity: Entity } | { kind: "unread"; name: string };

const PRIMARY: ReadonlySet<string> = new Set(["PrimaryColumn", "PrimaryGeneratedColumn"]);
const COLUMNS: ReadonlySet<string> = new Set([
  "Column",
  "PrimaryColumn",
  "PrimaryGeneratedColumn",
  "CreateDateColumn",
  "UpdateDateColumn",
  "DeleteDateColumn",
  "VersionColumn",
]);
const INDEXES: ReadonlySet<string> = new Set(["Index", "Unique"]);

type Decorator = { name: string; call: ts.CallExpression };

function typeormDecorators(ctx: FileContext, node: ts.HasDecorators): Decorator[] {
  const found: Decorator[] = [];
  for (const decorator of ts.getDecorators(node) ?? []) {
    const call = decorator.expression;
    if (!ts.isCallExpression(call)) continue;
    const declared = declaredAs(ctx.types, calleeName(call.expression));
    if (declared.kind === "typeorm" && declared.owner === undefined) {
      found.push({ name: declared.name, call });
    }
  }
  return found;
}

/** A literal `true`, a literal `false`, or a value that is not one. */
function flag(value: ts.Expression | undefined): boolean | "unread" {
  if (value === undefined) return false;
  const bare = unwrapped(value);
  if (bare.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (bare.kind === ts.SyntaxKind.FalseKeyword) return false;
  return "unread";
}

/** The options object of a decorator call: its object argument; "unread" for another non-literal. */
function optionsOf(
  ctx: FileContext,
  call: ts.CallExpression,
): ts.ObjectLiteralExpression | undefined | "unread" {
  let options: ts.ObjectLiteralExpression | undefined;
  for (const argument of call.arguments) {
    const bare = unwrapped(argument);
    if (literalText(bare) !== undefined || ts.isArrayLiteralExpression(bare)) continue;
    if (ts.isArrowFunction(bare) || ts.isFunctionExpression(bare)) continue;
    const object = objectLiteralOf(ctx.types, bare);
    if (object === undefined) return "unread";
    options = object;
  }
  return options;
}

/** An option's value as written, or undefined when there are no options or it is absent. */
function option(
  options: ts.ObjectLiteralExpression | undefined,
  name: string,
): ts.Expression | undefined {
  const property = options === undefined ? undefined : propertyOf(options, name);
  return property === undefined ? undefined : unwrapped(property.initializer);
}

/** The property names an index or constraint lists: `["tenantId", "email"]`; "unread" otherwise. */
function fieldsOf(call: ts.CallExpression): string[] | "unread" {
  for (const argument of call.arguments) {
    const bare = unwrapped(argument);
    if (ts.isArrowFunction(bare) || ts.isFunctionExpression(bare)) return "unread";
    if (!ts.isArrayLiteralExpression(bare)) continue;
    const fields: string[] = [];
    for (const element of bare.elements) {
      const text = literalText(unwrapped(element));
      if (text === undefined) return "unread";
      fields.push(text);
    }
    return fields;
  }
  return "unread";
}

/** Reads the unique columns of an entity class and the classes it extends. */
export function readEntity(ctx: FileContext, declaration: ts.ClassDeclaration): EntityRead {
  const name = declaration.name?.text ?? "the entity";
  const entity: Entity = {
    name,
    primary: [],
    unique: [],
    columns: new Map(),
    joinColumns: new Map(),
  };
  const unread = (): EntityRead => ({ kind: "unread", name });
  const read = (cls: ts.ClassDeclaration): boolean => {
    for (const clause of cls.heritageClauses ?? []) {
      if (clause.token !== ts.SyntaxKind.ExtendsKeyword) continue;
      for (const written of clause.types) {
        const declared = declaredAs(ctx.types, calleeName(written.expression));
        if (declared.kind === "typeorm") continue;
        if (declared.kind !== "own" || !ts.isClassDeclaration(declared.node)) return false;
        if (!read(declared.node)) return false;
      }
    }
    for (const decorator of typeormDecorators(ctx, cls)) {
      if (!INDEXES.has(decorator.name)) continue;
      const options = optionsOf(ctx, decorator.call);
      if (options === "unread") return false;
      const unique = decorator.name === "Unique" || flag(option(options, "unique"));
      if (unique === "unread") return false;
      if (!unique) continue;
      const fields = fieldsOf(decorator.call);
      if (fields === "unread") return false;
      entity.unique.push(fields);
    }
    for (const member of cls.members) {
      if (!ts.isPropertyDeclaration(member)) continue;
      const property = member.name.getText();
      const decorators = typeormDecorators(ctx, member);
      const join = decorators.find((decorator) => decorator.name === "JoinColumn");
      if (join !== undefined && decorators.some((decorator) => decorator.name === "OneToOne")) {
        const options = optionsOf(ctx, join.call);
        if (options === "unread") return false;
        const name = option(options, "name");
        const column = name === undefined ? `${property}Id` : literalText(name);
        if (column === undefined) return false;
        entity.joinColumns.set(property, column);
      }
      for (const decorator of decorators) {
        if (!COLUMNS.has(decorator.name) && !INDEXES.has(decorator.name)) continue;
        const options = optionsOf(ctx, decorator.call);
        if (options === "unread") return false;
        const unique = flag(option(options, "unique"));
        if (unique === "unread") return false;
        if (unique || decorator.name === "Unique") entity.unique.push([property]);
        if (PRIMARY.has(decorator.name)) entity.primary.push(property);
        if (COLUMNS.has(decorator.name)) {
          const column = option(options, "name");
          entity.columns.set(property, column === undefined ? undefined : literalText(column));
        }
      }
    }
    return true;
  };
  if (!read(declaration)) return unread();
  if (entity.primary.length > 0) entity.unique.unshift(entity.primary);
  for (const [relation, column] of entity.joinColumns) {
    entity.unique.push([relation]);
    // A column property that holds the same foreign key: `@Column() profileId`.
    for (const [property, name] of entity.columns) {
      if ((name ?? property) === column) entity.unique.push([property]);
    }
  }
  return { kind: "read", entity };
}

/**
 * Whether ordering by `columns` (the properties, in order) gives every row its own place: some
 * unique set is all in the order and the order ends with one of its columns.
 */
export function orderIsUnique(
  entity: Entity,
  columns: readonly string[],
  /** Columns the query fixes to one value (an equality in `where`): they count as ordered. */
  fixed: readonly string[] = [],
): boolean {
  const last = columns.at(-1);
  if (last === undefined) return false;
  return entity.unique.some(
    (set) => set.includes(last) && set.every((c) => columns.includes(c) || fixed.includes(c)),
  );
}

/** The property a column reference names: the property itself, or its database name. */
export function propertyNamed(entity: Entity, column: string): string | undefined {
  if (entity.columns.has(column)) return column;
  for (const [property, name] of entity.columns) if (name === column) return property;
  return undefined;
}

/** The `@VersionColumn` of an entity class or a class it extends. */
export type VersionRead =
  | { kind: "read"; version: VersionColumn | undefined }
  /** A class it extends is not in the project, so its columns are not known. */
  | { kind: "unread" };

/** A version column: its property, and its database name when the options give one. */
export type VersionColumn = { property: string; column: string | undefined };

/** The `@VersionColumn` an entity class declares, read from it and its base classes. */
export function versionColumnOf(ctx: FileContext, declaration: ts.ClassDeclaration): VersionRead {
  for (const member of declaration.members) {
    if (!ts.isPropertyDeclaration(member)) continue;
    for (const decorator of typeormDecorators(ctx, member)) {
      if (decorator.name !== "VersionColumn") continue;
      const options = optionsOf(ctx, decorator.call);
      const name = options === "unread" ? undefined : option(options, "name");
      return {
        kind: "read",
        version: {
          property: member.name.getText(),
          column: name === undefined ? undefined : literalText(name),
        },
      };
    }
  }
  for (const clause of declaration.heritageClauses ?? []) {
    if (clause.token !== ts.SyntaxKind.ExtendsKeyword) continue;
    for (const written of clause.types) {
      const declared = declaredAs(ctx.types, calleeName(written.expression));
      // TypeORM's own `BaseEntity` declares no column.
      if (declared.kind === "typeorm") continue;
      if (declared.kind !== "own" || !ts.isClassDeclaration(declared.node)) {
        return { kind: "unread" };
      }
      const base = versionColumnOf(ctx, declared.node);
      if (base.kind === "unread" || base.version !== undefined) return base;
    }
  }
  return { kind: "read", version: undefined };
}

/** How many rows of the other entity a relation joins to one row of this one. */
export type RelationKind = "one-to-many" | "many-to-many" | "many-to-one" | "one-to-one";

const RELATIONS: ReadonlyMap<string, RelationKind> = new Map([
  ["OneToMany", "one-to-many"],
  ["ManyToMany", "many-to-many"],
  ["ManyToOne", "many-to-one"],
  ["OneToOne", "one-to-one"],
]);

/** A relation property of an entity, as its decorator declares it. */
export type Relation = {
  property: string;
  kind: RelationKind;
  /** `eager: true`: `find*` loads it unless told not to; "unread" when the option is not a literal. */
  eager: boolean | "unread";
  /** Typed `Promise<T>` (or `lazy: true`): TypeORM loads it when it is awaited. */
  lazy: boolean;
  /** Declared `orders?: Order[]`: TypeScript already reports a read that does not handle it. */
  optional: boolean;
  /** The type as the code writes it: `Order[]`. */
  typeText: string;
  /** The entity class it joins to, when `() => Order` names a class of the project. */
  target: ts.ClassDeclaration | undefined;
};

/** The class a relation decorator's first argument returns: `Order` in `() => Order`. */
function relationTarget(
  ctx: FileContext,
  call: ts.CallExpression,
): ts.ClassDeclaration | undefined {
  const first = call.arguments[0];
  const fn = first === undefined ? undefined : unwrapped(first);
  if (fn === undefined || (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn))) {
    return undefined;
  }
  const body = ts.isArrowFunction(fn) && !ts.isBlock(fn.body) ? unwrapped(fn.body) : undefined;
  if (body === undefined || !ts.isIdentifier(body)) return undefined;
  const declared = declaredAs(ctx.types, body);
  return declared.kind === "own" && ts.isClassDeclaration(declared.node)
    ? declared.node
    : undefined;
}

function isPromiseType(node: ts.TypeNode | undefined): boolean {
  return (
    node !== undefined &&
    ts.isTypeReferenceNode(node) &&
    ts.isIdentifier(node.typeName) &&
    node.typeName.text === "Promise"
  );
}

/**
 * The relation properties of an entity class and the classes it extends, by property. A base
 * class outside the project adds none: its relations are not read.
 */
export function relationsOf(
  ctx: FileContext,
  declaration: ts.ClassDeclaration,
): Map<string, Relation> {
  const found = new Map<string, Relation>();
  const read = (cls: ts.ClassDeclaration): void => {
    for (const clause of cls.heritageClauses ?? []) {
      if (clause.token !== ts.SyntaxKind.ExtendsKeyword) continue;
      for (const written of clause.types) {
        const declared = declaredAs(ctx.types, calleeName(written.expression));
        if (declared.kind === "own" && ts.isClassDeclaration(declared.node)) read(declared.node);
      }
    }
    for (const member of cls.members) {
      if (!ts.isPropertyDeclaration(member)) continue;
      for (const decorator of typeormDecorators(ctx, member)) {
        const kind = RELATIONS.get(decorator.name);
        if (kind === undefined) continue;
        const options = optionsOf(ctx, decorator.call);
        const eager = options === "unread" ? "unread" : flag(option(options, "eager"));
        const lazy = options === "unread" ? false : flag(option(options, "lazy"));
        const property = member.name.getText();
        found.set(property, {
          property,
          kind,
          eager,
          lazy: lazy === true || isPromiseType(member.type),
          optional: member.questionToken !== undefined,
          typeText: member.type === undefined ? "" : member.type.getText(),
          target: relationTarget(ctx, decorator.call),
        });
      }
    }
  };
  read(declaration);
  return found;
}

/** Whether a relation joins more than one row of the other entity to each row. */
export function joinsMany(relation: Relation): boolean {
  return relation.kind === "one-to-many" || relation.kind === "many-to-many";
}

/**
 * The entity class an expression holds: `User` for a value typed `User`, `User | null` or, with
 * `list`, `User[]`; with `whole`, only when the class is the value's whole type (not a member of
 * an intersection). Undefined when it is not one class of the project.
 */
export function entityClassOf(
  ctx: FileContext,
  node: ts.Node,
  list: boolean,
  whole = false,
): ts.ClassDeclaration | undefined {
  const held = ctx.types.instanceClassesOf(node, 0);
  if (held.any) return undefined;
  const path = list ? "[]" : "";
  const classes = held.classes.filter((one) => one.path === path);
  const [only] = classes;
  if (only === undefined || classes.length > 1) return undefined;
  // `whole`: the value is typed as the class itself (or it or `null`), not `User & { orders }`.
  if (whole && !only.whole) return undefined;
  return ctx.types.isOwnFile(only.declaration.getSourceFile().fileName)
    ? only.declaration
    : undefined;
}

/** The table name TypeORM's default naming gives a class: `snakeCase` of its name. */
function snakeCase(name: string): string {
  return name
    .replace(/([A-Z])([A-Z])([a-z])/g, "$1_$2$3")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase();
}

/**
 * The table an entity class is stored in: `@Entity("users")`, `@Entity({ name: "users" })`, or
 * the default naming strategy's `snakeCase` of the class name. Undefined when the name is written
 * but not as a literal.
 */
export function tableNameOf(
  ctx: FileContext,
  declaration: ts.ClassDeclaration,
): string | undefined {
  const fallback = snakeCase(declaration.name?.text ?? "");
  for (const decorator of typeormDecorators(ctx, declaration)) {
    if (decorator.name !== "Entity") continue;
    const [first] = decorator.call.arguments;
    if (first === undefined) return fallback;
    const text = literalText(unwrapped(first));
    if (text !== undefined) return text;
    const options = objectLiteralOf(ctx.types, first);
    if (options === undefined) return undefined;
    const name = option(options, "name");
    if (name === undefined) return fallback;
    return literalText(name);
  }
  return fallback;
}
