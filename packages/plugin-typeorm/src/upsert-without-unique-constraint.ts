import { defineRule } from "@stateward/core";
import ts from "@stateward/core/typescript";
import type { FileContext, Location } from "@stateward/core";
import { readEntity, tableNameOf } from "./entities.js";
import type { Entity } from "./entities.js";
import { driverOfEntity, featuresIn, modelOf, sourcesIn } from "./sources.js";
import type { Feature, SourceRead } from "./sources.js";
import { uniqueSetsIn } from "./sql.js";
import type { UniqueSet } from "./sql.js";
import {
  calleeName,
  declaredAs,
  entityClassOfType,
  entityText,
  isTypeorm,
  literalText,
  locationOf,
  objectLiteralOf,
  onManager,
  onRepositoryOrManager,
  propertyOf,
  typeormCall,
  unwrapped,
} from "./typeorm.js";
import type { TypeormCall } from "./typeorm.js";

/** A conflict target the entity's decorators do not declare unique, to look for in migrations. */
type Conflict = {
  location: Location;
  /** `upsert` or `orUpdate`. */
  method: string;
  entity: string;
  /** The table, or null when `@Entity` names it with something other than a literal. */
  table: string | null;
  /** As written: property names for `upsert`, column names for `orUpdate`. */
  written: string[];
  /** The properties they name. */
  properties: string[];
  /** The database columns they name. */
  columns: string[];
  /** The symbol id of the entity class: its data source decides the driver. */
  entityId: string | null;
};

type Found = { message: string; hint: string; location: Location; entityId: string | null };

type Summary = {
  conflicts: Conflict[];
  /** What this file reports or cannot read on its own. */
  found: Found[];
  unread: Found[];
  /** The unique sets the file's migrations create. */
  uniques: UniqueSet[];
  /** The file has migrations (classes implementing `MigrationInterface`). */
  migrations: number;
  /** Migrations whose schema changes are not SQL string literals. */
  unreadMigrations: Location[];
  /** The data sources the file creates. */
  sources: SourceRead[];
  /** The entities the file registers to a connection by name. */
  features: Feature[];
};

const TURN_OFF =
  'turn the rule off for this project: `"typeorm/upsert-without-unique-constraint": "off"`';

const MIGRATION: ReadonlySet<string> = new Set(["MigrationInterface"]);

/** A finding of the summary, without the entity it is about. */
function finding(found: Found): { message: string; hint: string; location: Location } {
  return { message: found.message, hint: found.hint, location: found.location };
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item) => b.includes(item));
}

function methodName(call: ts.CallExpression): ts.Node {
  const callee = call.expression;
  return ts.isPropertyAccessExpression(callee) ? callee.name : callee;
}

/** The strings of a literal array or a single string literal; undefined for anything else. */
function strings(node: ts.Expression): string[] | undefined {
  const bare = unwrapped(node);
  const single = literalText(bare);
  if (single !== undefined) return [single];
  if (!ts.isArrayLiteralExpression(bare)) return undefined;
  const texts: string[] = [];
  for (const element of bare.elements) {
    const text = literalText(unwrapped(element));
    if (text === undefined) return undefined;
    texts.push(text);
  }
  return texts;
}

/** The conflict paths of `upsert`: `["email"]`, `{ conflictPaths: ["email"] }` or `{ conflictPaths: { email: true } }`. */
function conflictPaths(ctx: FileContext, node: ts.Expression): string[] | undefined {
  const listed = strings(node);
  if (listed !== undefined) return listed;
  const options = objectLiteralOf(ctx.types, node);
  const paths = options === undefined ? undefined : propertyOf(options, "conflictPaths");
  if (paths === undefined) return undefined;
  const value = unwrapped(paths.initializer);
  const array = strings(value);
  if (array !== undefined) return array;
  if (!ts.isObjectLiteralExpression(value)) return undefined;
  const names: string[] = [];
  for (const property of value.properties) {
    if (!ts.isPropertyAssignment(property)) return undefined;
    if (unwrapped(property.initializer).kind !== ts.SyntaxKind.TrueKeyword) continue;
    names.push(property.name.getText());
  }
  return names;
}

function entityNamed(ctx: FileContext, cls: ts.ClassDeclaration | undefined) {
  if (cls === undefined) return undefined;
  const read = readEntity(ctx, cls);
  return { cls, read };
}

/** The symbol id of an entity class. */
function idOf(ctx: FileContext, cls: ts.ClassDeclaration | undefined): string | null {
  return cls?.name === undefined ? null : (ctx.types.symbolAt(cls.name)?.id ?? null);
}

function listOf(names: readonly string[]): string {
  return names.join(", ");
}

function addConflict(
  ctx: FileContext,
  out: Summary,
  call: ts.CallExpression,
  method: string,
  entity: Entity,
  cls: ts.ClassDeclaration,
  written: string[],
  properties: string[],
): void {
  if (entity.unique.some((set) => sameSet(set, properties))) return;
  out.conflicts.push({
    location: locationOf(methodName(call), ctx.file),
    method,
    entity: entity.name,
    table: tableNameOf(ctx, cls) ?? null,
    written,
    properties,
    columns: properties.map(
      (property) => entity.columns.get(property) ?? entity.joinColumns.get(property) ?? property,
    ),
    entityId: idOf(ctx, cls),
  });
}

const UNREAD_ENTITY = "declare the entity in the project with literal decorator options";

function readUpsert(ctx: FileContext, found: TypeormCall, out: Summary): void {
  if (!onRepositoryOrManager(found)) return;
  const manager = onManager(found);
  const call = found.call;
  const argument = call.arguments[manager ? 2 : 1];
  if (argument === undefined) return;
  const at = locationOf(methodName(call), ctx.file);
  const paths = conflictPaths(ctx, argument);
  if (paths === undefined) {
    out.unread.push({
      message:
        "not checked: whether `upsert` has a unique constraint to update on: its conflict paths are not literals",
      hint: 'write the conflict paths as an array of strings in the call: `["email"]`',
      location: at,
      entityId: null,
    });
    return;
  }
  const target = manager ? call.arguments[0] : undefined;
  let cls: ts.ClassDeclaration | undefined;
  if (target === undefined) cls = entityClassOfType(ctx.types, found.receiver);
  else {
    const declared = declaredAs(ctx.types, unwrapped(target));
    cls =
      declared.kind === "own" && ts.isClassDeclaration(declared.node) ? declared.node : undefined;
  }
  const name = cls?.name?.text;
  const entity = entityNamed(ctx, cls);
  if (entity === undefined || entity.read.kind === "unread") {
    out.unread.push({
      message: `not checked: whether \`upsert\` on \`[${listOf(paths)}]\` has a unique constraint: the columns of ${entityText(name)} cannot be read`,
      hint: UNREAD_ENTITY,
      location: at,
      entityId: idOf(ctx, cls),
    });
    return;
  }
  addConflict(ctx, out, call, "upsert", entity.read.entity, entity.cls, paths, paths);
}

/** The string literal in a conflict target that writes `name`, or the target itself. */
function elementNamed(target: ts.Expression, name: string): ts.Node {
  const bare = unwrapped(target);
  if (!ts.isArrayLiteralExpression(bare)) return bare;
  return bare.elements.find((element) => literalText(unwrapped(element)) === name) ?? bare;
}

function readOrUpdate(ctx: FileContext, found: TypeormCall, out: Summary): void {
  if (found.owner !== "InsertQueryBuilder") return;
  const call = found.call;
  const [, target] = call.arguments;
  if (target === undefined) return;
  const at = locationOf(methodName(call), ctx.file);
  const written = strings(target);
  if (written === undefined) {
    out.unread.push({
      message:
        "not checked: whether `orUpdate` has a unique constraint to update on: its conflict target is not a literal",
      hint: 'write the conflict target as an array of column names in the call: `["email"]`',
      location: at,
      entityId: null,
    });
    return;
  }
  const cls = entityClassOfType(ctx.types, call);
  const name = cls?.name?.text;
  const entityId = idOf(ctx, cls);
  const entity = entityNamed(ctx, cls);
  if (entity === undefined || entity.read.kind === "unread") {
    out.unread.push({
      message: `not checked: whether \`orUpdate\` on \`[${listOf(written)}]\` has a unique constraint: the columns of ${entityText(name)} cannot be read`,
      hint: UNREAD_ENTITY,
      location: at,
      entityId,
    });
    return;
  }
  const columns = entity.read.entity.columns;
  const properties: string[] = [];
  for (const column of written) {
    const named = [...columns].find(([, written]) => written === column)?.[0];
    if (named !== undefined) {
      properties.push(named);
      continue;
    }
    const declared = columns.get(column);
    if (columns.has(column) && declared !== undefined && declared !== column) {
      out.found.push({
        message: `\`orUpdate\` names the property \`${column}\`; PostgreSQL needs the column name \`${declared}\` (error 42703)`,
        hint: `use \`"${declared}"\``,
        location: locationOf(elementNamed(target, column), ctx.file),
        entityId,
      });
      return;
    }
    if (!columns.has(column)) {
      out.unread.push({
        message: `not checked: whether \`orUpdate\` on \`[${listOf(written)}]\` has a unique constraint: \`${column}\` is not a column \`${entity.read.entity.name}\` declares`,
        hint: "write the column's database name, as its `name` option gives it",
        location: at,
        entityId,
      });
      return;
    }
    properties.push(column);
  }
  addConflict(ctx, out, call, "orUpdate", entity.read.entity, entity.cls, written, properties);
}

/** Whether a class implements TypeORM's `MigrationInterface`. */
function isMigration(ctx: FileContext, cls: ts.ClassDeclaration): boolean {
  return (cls.heritageClauses ?? []).some(
    (clause) =>
      clause.token === ts.SyntaxKind.ImplementsKeyword &&
      clause.types.some((written) =>
        isTypeorm(ctx.types, calleeName(written.expression), MIGRATION),
      ),
  );
}

/** The unique sets a migration's `up` creates, from the SQL it writes; unread when it changes the schema otherwise. */
function readMigration(ctx: FileContext, cls: ts.ClassDeclaration, out: Summary): void {
  out.migrations += 1;
  const up = cls.members.find(
    (member) => ts.isMethodDeclaration(member) && member.name.getText() === "up",
  );
  if (up === undefined || !ts.isMethodDeclaration(up) || up.body === undefined) return;
  let unread: ts.Node | undefined;
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const found = typeormCall(ctx, node);
      if (found?.owner === "QueryRunner" && found.method !== "query") unread ??= node;
      if (found?.method === "query") {
        const [sql] = node.arguments;
        const text = sql === undefined ? undefined : literalText(unwrapped(sql));
        if (text === undefined) unread ??= sql ?? node;
        else out.uniques.push(...uniqueSetsIn(text));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(up.body);
  if (unread !== undefined) out.unreadMigrations.push(locationOf(unread, ctx.file));
}

function summarize(ctx: FileContext): Summary | undefined {
  const out: Summary = {
    conflicts: [],
    found: [],
    unread: [],
    uniques: [],
    migrations: 0,
    unreadMigrations: [],
    sources: sourcesIn(ctx),
    features: featuresIn(ctx),
  };
  const visit = (node: ts.Node): void => {
    if (ts.isClassDeclaration(node) && isMigration(ctx, node)) readMigration(ctx, node, out);
    if (ts.isCallExpression(node)) {
      const found = typeormCall(ctx, node);
      if (found?.method === "upsert") readUpsert(ctx, found, out);
      if (found?.method === "orUpdate") readOrUpdate(ctx, found, out);
    }
    ts.forEachChild(node, visit);
  };
  visit(ctx.sourceFile);
  const empty =
    out.conflicts.length === 0 &&
    out.found.length === 0 &&
    out.unread.length === 0 &&
    out.migrations === 0 &&
    out.sources.length === 0 &&
    out.features.length === 0;
  return empty ? undefined : out;
}

const EXPLAIN = `# typeorm/upsert-without-unique-constraint

No unique constraint covers exactly \`email\`, so PostgreSQL rejects the upsert below.

\`\`\`ts example-bad
import { Column, Entity, PrimaryGeneratedColumn, Repository } from "typeorm";

@Entity()
export class User {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "text" })
  email!: string;

  @Column({ type: "text" })
  name!: string;
}

export function saveUser(users: Repository<User>, email: string, name: string) {
  return users.upsert({ email, name }, ["email"]);
}
\`\`\`

Declare the constraint the upsert relies on:

\`\`\`ts example-good
import { Column, Entity, PrimaryGeneratedColumn, Repository, Unique } from "typeorm";

@Entity()
@Unique(["email"])
export class User {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "text" })
  email!: string;

  @Column({ type: "text" })
  name!: string;
}

export function saveUser(users: Repository<User>, email: string, name: string) {
  return users.upsert({ email, name }, ["email"]);
}
\`\`\`

There is no quick fix: adding a unique constraint to a table with duplicate rows fails until the duplicates are resolved.

## Why it matters

PostgreSQL's \`INSERT\` reference: the conflict target infers a unique index whose columns are exactly the ones listed, in any order, and "If an attempt at inference is unsuccessful, an error is raised." Measured on TypeORM 0.3.17 with PostgreSQL 16, with \`@Unique(["tenantId", "email"])\`: \`upsert(…, ["email"])\` and \`upsert(…, { conflictPaths: ["tenantId", "email", "balance"] })\` failed with 42P10 "there is no unique or exclusion constraint matching the ON CONFLICT specification"; \`["email", "tenantId"]\` worked. \`upsert\` takes property names; \`orUpdate(["balance"], ["tenantId", "email"])\` sent them as written and failed with 42703 "column "tenantId" does not exist", and \`["tenant_id", "email"]\` worked.

It reads \`upsert(values, conflictPaths)\` on a repository or an entity manager, with the paths as an array, \`{ conflictPaths: [...] }\` or \`{ conflictPaths: { email: true } }\`, and \`orUpdate(columns, conflictTarget)\` on an insert query builder. A set of columns is unique when it is the primary key, a column with \`unique: true\`, the columns of \`@Unique([...])\` or \`@Index([...], { unique: true })\`, or the foreign key of a \`@OneToOne\` with \`@JoinColumn\` (TypeORM creates a unique constraint on it), read from the entity class and the classes it extends. Column names are the \`name\` option, else the property name (TypeORM's default naming).

When the entity declares no such constraint, the rule reads the project's migrations (classes that implement \`MigrationInterface\`) for \`CREATE UNIQUE INDEX … ON table (…)\`, \`ADD CONSTRAINT … UNIQUE (…)\` and \`UNIQUE (…)\`, \`PRIMARY KEY (…)\` or a column's own \`UNIQUE\` or \`PRIMARY KEY\` in \`CREATE TABLE\`, written as SQL string literals in \`up\`.

The error codes are PostgreSQL's. Each upsert is judged by the driver of the data source that holds its entity: the data source of the connection it is registered to (\`forFeature([Entity], "logs")\`, \`@InjectRepository(Entity, "logs")\`), else the one whose \`entities\` lists the class (or every data source whose \`entities\` is not a list of classes). When that is another database (MySQL has no conflict target), when its \`type\` is not a literal, or when the project's data sources use several drivers and which one holds the entity is not read (an \`entities\` given as paths), the upsert is "not checked"; with no data source in the project, the rule reads it as PostgreSQL.

The pack is experimental: its findings have not yet been measured on enough real projects.

## When it says “not checked”

- the conflict paths or target are not literals;
- the entity's class is not in the project, or its decorators' options are not literals;
- an \`orUpdate\` names a column the entity does not declare;
- a migration changes the schema with something other than SQL string literals (\`queryRunner.createIndex(…)\`, SQL built from values), and no migration declares the constraint;
- a data source names \`migrations\` and none of them is in the project;
- the entity's data source is another database, its \`type\` is not a literal, or which of several drivers holds it is not read.

## What it does not catch

- constraints created outside the project's migrations (by hand, or by another service);
- a project with a custom naming strategy, whose column names differ from the property names without a \`name\` option;
- a unique index with a \`WHERE\` clause, which needs the same condition in the conflict target.

## Turn it on or off

\`\`\`ts
rules: { "typeorm/upsert-without-unique-constraint": "off" } // or "warning"
\`\`\`
`;

export const upsertWithoutUniqueConstraint = defineRule<Summary>({
  kind: "project",
  meta: {
    description:
      "An `upsert` or `.orUpdate()` whose conflict columns are not exactly the columns of a unique constraint, or an `orUpdate` given a property name for a column named otherwise: PostgreSQL rejects the statement.",
    summary:
      "an `upsert` whose conflict columns have no unique constraint, which PostgreSQL rejects",
    defaultSeverity: "error",
    tier: "core",
    group: "queries",
    explain: EXPLAIN,
  },
  summarize,
  check(summaries, ctx) {
    const all = [...summaries.values()];
    const uniques = all.flatMap((summary) => summary.uniques);
    const migrations = all.reduce((sum, summary) => sum + summary.migrations, 0);
    const unreadMigration = all.some((summary) => summary.unreadMigrations.length > 0);
    const model = modelOf(all);
    const { sources } = model;
    const declared = sources.some((source) => source.migrations);
    /**
     * Why the entity's driver is not known to reject a conflict target with no unique constraint,
     * as PostgreSQL does, and the fix; undefined when it is. A project with no data source is
     * judged as PostgreSQL: the conflict target is PostgreSQL's syntax.
     */
    const otherDriver = (entityId: string | null): { why: string; hint: string } | undefined => {
      const driver = driverOfEntity(model, entityId ?? undefined);
      if (driver.kind === "read") {
        return driver.fact.conflictTargetMustBeUnique
          ? undefined
          : { why: `the data source is \`${driver.type}\`, not PostgreSQL`, hint: TURN_OFF };
      }
      switch (driver.cause) {
        case "no-source":
          return undefined;
        case "not-known":
          return { why: driver.why, hint: TURN_OFF };
        case "type-unread":
        case "several":
          return { why: driver.why, hint: driver.hint };
      }
    };
    for (const summary of all) {
      const judged = (one: { location: Location; entityId: string | null }): boolean => {
        const other = otherDriver(one.entityId);
        if (other === undefined) return true;
        ctx.unknown({
          message: `not checked: whether the conflict target is unique: ${other.why}`,
          hint: other.hint,
          location: one.location,
        });
        return false;
      };
      for (const found of summary.found) {
        if (judged(found)) ctx.report(finding(found));
      }
      for (const unread of summary.unread) ctx.unknown(finding(unread));
      for (const conflict of summary.conflicts) {
        if (!judged(conflict)) continue;
        const inMigration = uniques.some(
          (set) => set.table === conflict.table && sameSet(set.columns, conflict.columns),
        );
        if (inMigration) continue;
        const what = `\`${conflict.method}\` on \`[${listOf(conflict.written)}]\``;
        if (unreadMigration) {
          ctx.unknown({
            message: `not checked: whether ${what} has a unique constraint: a migration changes the schema without SQL text`,
            hint: "declare the constraint on the entity with `@Unique([...])`, or write the migration's SQL as string literals",
            location: conflict.location,
          });
          continue;
        }
        if (migrations === 0 && declared) {
          ctx.unknown({
            message: `not checked: whether ${what} has a unique constraint: its migrations are not in the project`,
            hint: "declare the constraint on the entity with `@Unique([...])`",
            location: conflict.location,
          });
          continue;
        }
        const listed = conflict.properties.map((property) => `"${property}"`).join(", ");
        ctx.report({
          message: `${what} has no unique constraint on \`${listOf(conflict.columns)}\` to match, so PostgreSQL rejects it (error 42P10)`,
          hint: `add \`@Unique([${listed}])\` to \`${conflict.entity}\`, or a unique index in a migration`,
          location: conflict.location,
        });
      }
    }
  },
});
