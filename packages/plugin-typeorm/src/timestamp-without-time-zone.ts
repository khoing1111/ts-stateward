import { defineRule } from "@stateward/core";
import ts from "@stateward/core/typescript";
import type { FileContext, Location } from "@stateward/core";
import { columnsOf, decoratorText, optionValue, propertyName } from "./columns.js";
import type { ColumnRead } from "./columns.js";
import { driverOfEntity, featuresIn, modelOf, sourcesIn } from "./sources.js";
import type { Feature, SourceModel, SourceRead } from "./sources.js";
import { calleeName, literalText, locationOf } from "./typeorm.js";

/**
 * The decorators whose column type defaults to `timestamp` on PostgreSQL: TypeORM 0.3.17's
 * `PostgresDriver.mappedDataTypes` sets `createDate`, `updateDate` and `deleteDate` to
 * `"timestamp"`, which `ColumnMetadata` uses when no `type` is given.
 */
const DATE_COLUMNS: ReadonlySet<string> = new Set([
  "CreateDateColumn",
  "UpdateDateColumn",
  "DeleteDateColumn",
]);

/** The property a project marker names its local-time columns in: `LocalTimestamp<"startsAt">`. */
const MARKER = "__localTimestamp";

/** A `timestamp` column, as a message names it, and its entity class's symbol id. */
type Found = { location: Location; property: string; entity: string | null };

type Unread = { message: string; hint: string; location: Location };

type Summary = { found: Found[]; unread: Unread[]; sources: SourceRead[]; features: Feature[] };

/** A column's type: written, a date column's default, none written, or a node not read. */
type ColumnType =
  | { kind: "written"; name: string }
  | { kind: "default" }
  | { kind: "none" }
  | { kind: "unread"; at: ts.Node };

/** The global constructors a `type` option may name, and the PostgreSQL type each gives. */
const CONSTRUCTOR_TYPES: Readonly<Record<string, string>> = {
  Date: "timestamp",
  String: "character varying",
  Number: "integer",
  Boolean: "boolean",
};

/**
 * TypeORM 0.3.17: `Column` takes the `design:type` of the property when no type is written
 * (decorator/columns/Column.js), and `PostgresDriver.normalizeType` makes `Date` a
 * `timestamp without time zone`, as it does for `type: Date`.
 */
function columnType(
  ctx: FileContext,
  column: ColumnRead,
  options: ts.ObjectLiteralExpression | undefined,
): ColumnType {
  const written = column.typeArgument ?? optionValue(options, "type");
  if (written === undefined) {
    const unwritten = options?.properties.find((p) => !ts.isPropertyAssignment(p));
    if (unwritten !== undefined) return { kind: "unread", at: unwritten };
    if (DATE_COLUMNS.has(column.decorator)) return { kind: "default" };
    return isDateProperty(ctx, column) ? { kind: "written", name: "timestamp" } : { kind: "none" };
  }
  const name = literalText(written);
  if (name !== undefined) return { kind: "written", name };
  const constructed = ts.isIdentifier(written) ? CONSTRUCTOR_TYPES[written.text] : undefined;
  if (constructed !== undefined && ctx.types.isPlatformName(written)) {
    return { kind: "written", name: constructed };
  }
  return { kind: "unread", at: written };
}

/** A `@Column()` property whose decorator metadata is the platform's `Date`. */
function isDateProperty(ctx: FileContext, column: ColumnRead): boolean {
  if (column.decorator !== "Column" && column.decorator !== "PrimaryColumn") return false;
  const metadata = ctx.types.metadataTypeOf(column.property);
  return (
    metadata.kind === "emitted" &&
    metadata.type.kind === "class" &&
    metadata.type.name === "Date" &&
    ctx.types.platformTypeOf(column.property.name) === "Date"
  );
}

/** The property names an entity class declares local time for, through the marker. */
function localColumns(ctx: FileContext, cls: ts.ClassDeclaration | undefined): Set<string> {
  const names = new Set<string>();
  if (cls === undefined) return names;
  const add = (node: ts.Node): void => {
    const tags = ctx.types.markerValuesOf(node, MARKER);
    if (tags === undefined || tags === "not-finite") return;
    for (const tag of tags) if (typeof tag.value === "string") names.add(tag.value);
  };
  for (const clause of cls.heritageClauses ?? []) {
    for (const written of clause.types) add(written);
  }
  return names;
}

function readColumn(ctx: FileContext, column: ColumnRead, out: Summary): void {
  const property = propertyName(column);
  if (column.options.kind === "unread") {
    out.unread.push({
      message: `not checked: whether \`${property}\` is \`timestamp\`: the options of \`${decoratorText(column)}\` are not an object literal`,
      hint: "write the options as an object literal in the decorator, or a `const` holding one",
      location: locationOf(column.options.at, ctx.file),
    });
    return;
  }
  const type = columnType(ctx, column, column.options.options);
  if (type.kind === "unread") {
    out.unread.push({
      message: `not checked: whether \`${property}\` is \`timestamp\`: its type is not a string literal`,
      hint: 'write the type as a string literal: `type: "timestamptz"`',
      location: locationOf(type.at, ctx.file),
    });
    return;
  }
  if (type.kind === "none") return;
  if (type.kind === "written" && type.name.toLowerCase() !== "timestamp") return;
  const cls = ts.findAncestor(column.property, ts.isClassDeclaration);
  if (localColumns(ctx, cls).has(property)) return;
  const written = column.typeArgument ?? optionValue(column.options.options, "type");
  const entity = cls?.name === undefined ? undefined : ctx.types.symbolAt(cls.name)?.id;
  out.found.push({
    location: locationOf(written ?? calleeName(column.call.expression), ctx.file),
    property,
    entity: entity ?? null,
  });
}

function summarize(ctx: FileContext): Summary | undefined {
  const out: Summary = {
    found: [],
    unread: [],
    sources: sourcesIn(ctx),
    features: featuresIn(ctx),
  };
  for (const column of columnsOf(ctx)) readColumn(ctx, column, out);
  const empty =
    out.found.length === 0 &&
    out.unread.length === 0 &&
    out.sources.length === 0 &&
    out.features.length === 0;
  return empty ? undefined : out;
}

const WRITE_POSTGRES = 'create the data source with an object literal that sets `type: "postgres"`';
const TURN_OFF =
  'turn the rule off for this project: `"typeorm/timestamp-without-time-zone": "off"`';

/**
 * Why the driver of a column's entity is not known to store `timestamp` without a time zone, the
 * fix, and the data source that decides it (where one finding stands for its columns); undefined
 * when it is PostgreSQL.
 */
function notPostgres(
  model: SourceModel,
  entity: string | null,
): { why: string; hint: string; at: Location | undefined } | undefined {
  const driver = driverOfEntity(model, entity ?? undefined);
  if (driver.kind === "unread") {
    // With no data source, the fix is one that says PostgreSQL; else the driver's own reason.
    const hint =
      driver.cause === "no-source"
        ? WRITE_POSTGRES
        : driver.cause === "not-known"
          ? TURN_OFF
          : driver.hint;
    return { why: driver.why, hint, at: driver.location };
  }
  if (driver.fact.timestampWithoutTimeZone) return undefined;
  return {
    why: `the data source is \`${driver.type}\`, not PostgreSQL`,
    hint: TURN_OFF,
    at: driver.location,
  };
}

const EXPLAIN = `# typeorm/timestamp-without-time-zone

TypeORM creates \`createdAt\` below as \`timestamp without time zone\`.

\`\`\`ts example-bad
import { CreateDateColumn, DataSource, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity()
export class Invoice {
  @PrimaryGeneratedColumn()
  id!: number;

  @CreateDateColumn()
  createdAt!: Date;
}

export const dataSource = new DataSource({ type: "postgres", entities: [Invoice] });
\`\`\`

Use \`timestamptz\`, which stores the instant:

\`\`\`ts example-good
import { CreateDateColumn, DataSource, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity()
export class Invoice {
  @PrimaryGeneratedColumn()
  id!: number;

  @CreateDateColumn({ type: "timestamptz" })
  createdAt!: Date;
}

export const dataSource = new DataSource({ type: "postgres", entities: [Invoice] });
\`\`\`

There is no quick fix: changing the type of an existing column needs a migration, and \`ALTER COLUMN … TYPE timestamptz\` reads the stored values in the server's time zone.

When local time is meant (a shift that starts at 09:00 wherever it is), say so, and the column is not reported. Either write the type in full, \`type: "timestamp without time zone"\`, or declare it on the entity with a type the project owns:

\`\`\`ts
/** Columns that hold a local time on purpose; stateward reads the property name. */
export type LocalTimestamp<K extends string> = { readonly __localTimestamp?: K } & object;

@Entity()
export class Shift implements LocalTimestamp<"startsAt"> {
  @Column({ type: "timestamp" })
  startsAt!: Date;
}
\`\`\`

The type adds nothing at run time. It is recognised by its property name, \`__localTimestamp\`, whatever it is called, as an interface or a type, and lists the property names of the local-time columns. \`& object\` lets a class implement it: TypeScript rejects \`implements\` of a type whose only property is optional and that the class does not declare (error 2559).

## Why it matters

PostgreSQL's documentation says of \`timestamp without time zone\` that it "will silently ignore any time zone indication", and that \`timestamp with time zone\` is "stored internally as UTC". Measured on TypeORM 0.3.17 with PostgreSQL 16: the instant \`2026-01-15T10:00:00Z\`, written by a process with \`TZ=Asia/Ho_Chi_Minh\`, was stored in a \`timestamp\` column as \`2026-01-15 17:00:00\`; a process with \`TZ=UTC\` read it back as \`2026-01-15T17:00:00.000Z\`, seven hours off. The \`timestamptz\` column read back correctly in both. TypeORM 0.3.17 and 1.1.3 both create \`@CreateDateColumn\`, \`@UpdateDateColumn\` and \`@DeleteDateColumn\` as \`timestamp without time zone\` when no \`type\` is given.

It reads \`@Column\`, \`@PrimaryColumn\`, \`@CreateDateColumn\`, \`@UpdateDateColumn\` and \`@DeleteDateColumn\` from \`typeorm\`, with the type as the first argument or the \`type\` option. \`type: Date\`, and a \`Date\` property with no type, are \`timestamp\` too: TypeORM takes the property's decorator metadata as its type, and its PostgreSQL driver maps \`Date\` to \`timestamp without time zone\`. \`@Column(() => Name)\` embeds another class's columns, which are read where that class declares them. It reports a column only when its entity's data source has \`type: "postgres"\`: the data source whose \`entities\` lists the class, or every one whose \`entities\` is not a list of classes (\`new DataSource(…)\`, \`TypeOrmModule.forRoot(…)\`, and a \`forRootAsync\` factory that returns an object literal). A project with PostgreSQL and MySQL data sources has each column judged by its own.

The pack is experimental: its findings have not yet been measured on enough real projects.

## When it says “not checked”

- the project has no data source (one finding per column), or the entity's data source has a \`type\` that is not a string literal or names another database, or the data sources use several drivers and which one holds the entity is not read (one finding at that data source, with the number of columns);
- the options of the decorator are not an object literal, or the \`type\` is not a string literal.

## What it does not catch

- columns created by migrations that the entity does not describe.
- which columns a data source that is not read covers: the finding at the data source gives their number, not their places.

## Turn it on or off

\`\`\`ts
rules: { "typeorm/timestamp-without-time-zone": "off" } // or "error"
\`\`\`
`;

export const timestampWithoutTimeZone = defineRule<Summary>({
  kind: "project",
  meta: {
    description:
      'A PostgreSQL column of type `timestamp`, which stores no time zone: `type: "timestamp"`, and the date columns without a `type`. Its value shifts with the time zone of the process that reads it.',
    summary: "a PostgreSQL `timestamp` column, whose value shifts with the reader's time zone",
    defaultSeverity: "warning",
    tier: "core",
    group: "columns",
    explain: EXPLAIN,
  },
  summarize,
  check(summaries, ctx) {
    const model = modelOf(summaries.values());
    // Columns whose data source is not PostgreSQL or not read, one finding per source and reason.
    const grouped = new Map<string, { why: string; hint: string; at: Location; count: number }>();
    for (const summary of summaries.values()) {
      for (const unread of summary.unread) ctx.unknown(unread);
      for (const found of summary.found) {
        const driver = notPostgres(model, found.entity);
        if (driver === undefined) {
          ctx.report({
            message: `\`${found.property}\` is \`timestamp\`, so its value shifts with the time zone of the process that reads it`,
            hint: `use \`type: "timestamptz"\`; if local time is meant, declare it: \`implements LocalTimestamp<"${found.property}">\`, or write \`"timestamp without time zone"\``,
            location: found.location,
          });
          continue;
        }
        if (driver.at === undefined) {
          ctx.unknown({
            message: `not checked: whether \`${found.property}\` keeps its time zone: ${driver.why}`,
            hint: driver.hint,
            location: found.location,
          });
          continue;
        }
        const key = `${driver.at.file}:${String(driver.at.start)}:${driver.why}`;
        const group = grouped.get(key);
        if (group === undefined) grouped.set(key, { ...driver, at: driver.at, count: 1 });
        else group.count += 1;
      }
    }
    for (const group of grouped.values()) {
      ctx.unknown({
        message: `not checked: whether ${group.count === 1 ? "1 `timestamp` column keeps its" : `${String(group.count)} \`timestamp\` columns keep their`} time zone: ${group.why}`,
        hint: group.hint,
        location: group.at,
      });
    }
  },
});
