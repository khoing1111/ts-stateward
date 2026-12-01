// What the pack knows of TypeORM, as data: its classes, its methods, its drivers and the
// behaviours that change by version. Rules ask this table; no rule keeps its own list. Each entry
// cites its evidence: a declaration file of a TypeORM version, its source, its changelog, or a
// probe run on PostgreSQL 16.

/** What a TypeORM class is to the rules. */
export type ClassKind = "repository" | "manager" | "builder" | "query-runner" | "data-source";

export type ClassFact = {
  readonly kind: ClassKind;
  /** It runs SQL. `MongoRepository` and `MongoEntityManager` do not: no SQL rule reads them. */
  readonly relational: boolean;
  readonly evidence: string;
};

const D017 = "typeorm 0.3.17 declarations";

/** The classes, by the name of the class or interface a method is declared in. */
export const CLASSES: Readonly<Record<string, ClassFact>> = {
  Repository: {
    kind: "repository",
    relational: true,
    evidence: `${D017}, repository/Repository.d.ts`,
  },
  TreeRepository: {
    kind: "repository",
    relational: true,
    evidence: `${D017}, repository/TreeRepository.d.ts`,
  },
  MongoRepository: {
    kind: "repository",
    relational: false,
    evidence: `${D017}, repository/MongoRepository.d.ts: it queries MongoDB collections`,
  },
  EntityManager: {
    kind: "manager",
    relational: true,
    evidence: `${D017}, entity-manager/EntityManager.d.ts`,
  },
  SqljsEntityManager: {
    kind: "manager",
    relational: true,
    evidence: `${D017}, entity-manager/SqljsEntityManager.d.ts`,
  },
  MongoEntityManager: {
    kind: "manager",
    relational: false,
    evidence: `${D017}, entity-manager/MongoEntityManager.d.ts: it queries MongoDB collections`,
  },
  QueryBuilder: {
    kind: "builder",
    relational: true,
    evidence: `${D017}, query-builder/QueryBuilder.d.ts`,
  },
  SelectQueryBuilder: {
    kind: "builder",
    relational: true,
    evidence: `${D017}, query-builder/SelectQueryBuilder.d.ts`,
  },
  InsertQueryBuilder: {
    kind: "builder",
    relational: true,
    evidence: `${D017}, query-builder/InsertQueryBuilder.d.ts`,
  },
  UpdateQueryBuilder: {
    kind: "builder",
    relational: true,
    evidence: `${D017}, query-builder/UpdateQueryBuilder.d.ts`,
  },
  DeleteQueryBuilder: {
    kind: "builder",
    relational: true,
    evidence: `${D017}, query-builder/DeleteQueryBuilder.d.ts`,
  },
  SoftDeleteQueryBuilder: {
    kind: "builder",
    relational: true,
    evidence: `${D017}, query-builder/SoftDeleteQueryBuilder.d.ts`,
  },
  RelationQueryBuilder: {
    kind: "builder",
    relational: true,
    evidence: `${D017}, query-builder/RelationQueryBuilder.d.ts`,
  },
  QueryRunner: {
    kind: "query-runner",
    relational: true,
    evidence: `${D017}, query-runner/QueryRunner.d.ts (an interface)`,
  },
  DataSource: {
    kind: "data-source",
    relational: true,
    evidence: `${D017}, data-source/DataSource.d.ts`,
  },
  Connection: {
    kind: "data-source",
    relational: true,
    evidence: "typeorm 0.3.17 declarations, connection/Connection.d.ts: it extends `DataSource`",
  },
};

/** The class names the table holds, for `TypeQueries.genericBaseOf`. */
export const CLASS_NAMES: ReadonlySet<string> = new Set(Object.keys(CLASSES));

/**
 * What a method does: loads entities, counts, tests for a row, aggregates, runs SQL and gives raw
 * rows (`raw`), writes, starts or extends a query builder (`builder`), runs a transaction, or runs
 * no query (`none`).
 */
export type Effect =
  "load" | "count" | "exists" | "aggregate" | "raw" | "write" | "builder" | "transaction" | "none";

/**
 * What a method gives: entity instances, a count, a boolean, a number, raw rows, the SQL text a
 * builder writes (`sql`, or `sql-and-parameters` for `getQueryAndParameters`), a repository on
 * the same connection as its receiver (`repository`), or another value.
 */
export type Returns =
  | "entity"
  | "entities"
  | "entities-and-count"
  | "count"
  | "boolean"
  | "number"
  | "raw"
  | "sql"
  | "sql-and-parameters"
  | "repository"
  | "other";

/**
 * What a query builder method adds to the query: a join (`selects`: the joined entity is selected;
 * `maps`: the joined rows are mapped into the property its first argument names), a selection,
 * the turn into a write (`insert()`, `update(User)`), or a new builder (`createQueryBuilder`,
 * `subQuery`).
 */
export type BuilderStep =
  | { readonly kind: "join"; readonly selects: boolean; readonly maps: boolean }
  | { readonly kind: "select" }
  | { readonly kind: "write" }
  | { readonly kind: "new" }
  /** `loadAllRelationIds()`: every relation holds the ids of its rows. */
  | { readonly kind: "relation-ids" };

/**
 * The argument that holds the find options (`find({ where })`) or the `where` itself
 * (`findBy(where)`), by its index on a repository. An entity manager's methods take the entity
 * first, so there it is the next argument.
 */
export type Argument = { readonly index: number; readonly holds: "options" | "where" };

export type MethodFact = {
  readonly effect: Effect;
  readonly returns: Returns;
  readonly argument?: Argument;
  /** The argument that is SQL text: `where("a.id = :id")`, `orderBy("a.name")`. */
  readonly sqlText?: number;
  /** What a query builder method adds to its query. */
  readonly step?: BuilderStep;
  /** The first version that has it, and the first that no longer does, when the evidence says. */
  readonly since?: string;
  readonly until?: string;
  readonly evidence: string;
};

const BY_ADDED =
  "changelog 0.3.0: findOneBy, findOneByOrFail, findBy, countBy, findAndCountBy added";
const EXISTS_ADDED =
  "changelog 0.3.18: exists and existsBy added; typeorm 0.3.20 declarations, repository/Repository.d.ts";
const ADDED_0324 =
  "changelog 0.3.24: the `sql` tagged template, updateAll and deleteAll added; typeorm 0.3.28 declarations, repository/Repository.d.ts";
const ABSENT_IN_1 = "absent from typeorm 1.1.3 declarations, repository/Repository.d.ts";

const OPTIONS: Argument = { index: 0, holds: "options" };
const WHERE: Argument = { index: 0, holds: "where" };

function method(
  effect: Effect,
  returns: Returns,
  evidence: string,
  more: {
    argument?: Argument;
    since?: string;
    until?: string;
    sqlText?: number;
    step?: BuilderStep;
  } = {},
): MethodFact {
  return { effect, returns, evidence, ...more };
}

/** The methods a repository and an entity manager share, with the same effect. */
function repositoryMethods(evidence: string): Record<string, MethodFact> {
  return {
    find: method("load", "entities", evidence, { argument: OPTIONS }),
    findBy: method("load", "entities", BY_ADDED, { argument: WHERE, since: "0.3.0" }),
    findAndCount: method("load", "entities-and-count", evidence, { argument: OPTIONS }),
    findAndCountBy: method("load", "entities-and-count", BY_ADDED, {
      argument: WHERE,
      since: "0.3.0",
    }),
    findOne: method("load", "entity", evidence, { argument: OPTIONS }),
    findOneOrFail: method("load", "entity", evidence, { argument: OPTIONS }),
    findOneBy: method("load", "entity", BY_ADDED, { argument: WHERE, since: "0.3.0" }),
    findOneByOrFail: method("load", "entity", BY_ADDED, { argument: WHERE, since: "0.3.0" }),
    findByIds: method("load", "entities", `${evidence}; ${ABSENT_IN_1}`, { until: "1.0.0" }),
    findOneById: method("load", "entity", `${evidence}; ${ABSENT_IN_1}`, { until: "1.0.0" }),
    preload: method("load", "entity", evidence),
    count: method("count", "count", evidence, { argument: OPTIONS }),
    countBy: method("count", "count", BY_ADDED, { argument: WHERE, since: "0.3.0" }),
    existsBy: method("exists", "boolean", EXISTS_ADDED, { argument: WHERE, since: "0.3.18" }),
    sum: method("aggregate", "number", evidence),
    average: method("aggregate", "number", evidence),
    minimum: method("aggregate", "number", evidence),
    maximum: method("aggregate", "number", evidence),
    query: method("raw", "raw", evidence),
    sql: method("raw", "raw", ADDED_0324, { since: "0.3.24" }),
    save: method("write", "other", evidence),
    insert: method("write", "other", evidence),
    update: method("write", "other", evidence),
    updateAll: method("write", "other", ADDED_0324, { since: "0.3.24" }),
    upsert: method("write", "other", evidence),
    delete: method("write", "other", evidence),
    deleteAll: method("write", "other", ADDED_0324, { since: "0.3.24" }),
    remove: method("write", "other", evidence),
    softDelete: method("write", "other", evidence),
    softRemove: method("write", "other", evidence),
    restore: method("write", "other", evidence),
    recover: method("write", "other", evidence),
    increment: method("write", "other", evidence),
    decrement: method("write", "other", evidence),
    clear: method("write", "other", evidence),
    createQueryBuilder: method("builder", "other", evidence, { step: { kind: "new" } }),
    create: method("none", "other", evidence),
    merge: method("none", "other", evidence),
    getId: method("none", "other", evidence),
    hasId: method("none", "other", evidence),
  };
}

const REPOSITORY = `${D017}, repository/Repository.d.ts`;
const MANAGER = `${D017}, entity-manager/EntityManager.d.ts`;
const TREE = `${D017}, repository/TreeRepository.d.ts`;
const SELECT = `${D017}, query-builder/SelectQueryBuilder.d.ts`;
const BUILDER = `${D017}, query-builder/QueryBuilder.d.ts`;
const DATA_SOURCE = `${D017}, data-source/DataSource.d.ts`;
const RUNNER = `${D017}, query-runner/QueryRunner.d.ts`;

/** The SQL builder methods that only add to the query; the query runs at a later call. */
const CHAIN = [
  "select",
  "addSelect",
  "from",
  "addFrom",
  "where",
  "andWhere",
  "orWhere",
  "whereInIds",
  "andWhereInIds",
  "orWhereInIds",
  "whereExists",
  "andWhereExists",
  "orWhereExists",
  "having",
  "andHaving",
  "orHaving",
  "orderBy",
  "addOrderBy",
  "groupBy",
  "addGroupBy",
  "limit",
  "offset",
  "take",
  "skip",
  "innerJoin",
  "leftJoin",
  "innerJoinAndSelect",
  "leftJoinAndSelect",
  "innerJoinAndMapOne",
  "innerJoinAndMapMany",
  "leftJoinAndMapOne",
  "leftJoinAndMapMany",
  "loadRelationIdAndMap",
  "loadRelationCountAndMap",
  "loadAllRelationIds",
  "setLock",
  "setOnLocked",
  "setFindOptions",
  "withDeleted",
  "distinct",
  "distinctOn",
  "cache",
  "useIndex",
  "setParameter",
  "setParameters",
  "setNativeParameters",
  "subQuery",
  "createQueryBuilder",
  "clone",
  "comment",
  "values",
  "into",
  "set",
  "orIgnore",
  "orUpdate",
  "onConflict",
  "returning",
  "output",
  "updateEntity",
  "whereEntity",
  "useTransaction",
  "setQueryRunner",
  "addCommonTableExpression",
  "maxExecutionTime",
  "timeTravelQuery",
  "fromDummy",
  "setOption",
  "callListeners",
  "disableEscaping",
  "of",
];

/** The chain methods whose first argument is SQL text. */
const SQL_TEXT: ReadonlySet<string> = new Set([
  "where",
  "andWhere",
  "orWhere",
  "having",
  "andHaving",
  "orHaving",
  "orderBy",
  "addOrderBy",
]);

/** The joins, whether they select the joined entity, and whether they map it into a property. */
const JOINS: Readonly<Record<string, BuilderStep>> = {
  innerJoin: { kind: "join", selects: false, maps: false },
  leftJoin: { kind: "join", selects: false, maps: false },
  innerJoinAndSelect: { kind: "join", selects: true, maps: false },
  leftJoinAndSelect: { kind: "join", selects: true, maps: false },
  innerJoinAndMapOne: { kind: "join", selects: true, maps: true },
  innerJoinAndMapMany: { kind: "join", selects: true, maps: true },
  leftJoinAndMapOne: { kind: "join", selects: true, maps: true },
  leftJoinAndMapMany: { kind: "join", selects: true, maps: true },
  loadRelationIdAndMap: { kind: "join", selects: true, maps: true },
  loadRelationCountAndMap: { kind: "join", selects: true, maps: true },
};

function chainStep(name: string): BuilderStep | undefined {
  if (name in JOINS) return JOINS[name];
  if (name === "select" || name === "addSelect") return { kind: "select" };
  if (name === "createQueryBuilder" || name === "subQuery") return { kind: "new" };
  if (name === "loadAllRelationIds") return { kind: "relation-ids" };
  return undefined;
}

function chainMethods(evidence: string): Record<string, MethodFact> {
  return Object.fromEntries(
    CHAIN.map((name) => {
      const step = chainStep(name);
      return [
        name,
        method("builder", "other", evidence, {
          ...(SQL_TEXT.has(name) ? { sqlText: 0 } : {}),
          ...(step === undefined ? {} : { step }),
        }),
      ];
    }),
  );
}

/** The SQL text a builder writes: a subquery's text, which runs no query by itself. */
function textMethods(evidence: string): Record<string, MethodFact> {
  return {
    getQuery: method("none", "sql", evidence),
    getSql: method("none", "sql", evidence),
    getQueryAndParameters: method("none", "sql-and-parameters", evidence),
    getParameters: method("none", "other", evidence),
    printSql: method("builder", "other", evidence),
    escape: method("none", "other", evidence),
    hasParameter: method("none", "other", evidence),
    hasRelation: method("none", "other", evidence),
  };
}

/** A write builder's own `execute`: it runs the `INSERT`, `UPDATE` or `DELETE`. */
function writeBuilder(evidence: string): Record<string, MethodFact> {
  return {
    ...chainMethods(evidence),
    ...textMethods(evidence),
    execute: method("write", "other", evidence),
  };
}

/** The methods, by the class or interface they are declared in, then by name. */
export const METHODS: Readonly<Record<string, Readonly<Record<string, MethodFact>>>> = {
  Repository: {
    ...repositoryMethods(REPOSITORY),
    // `exist` until 1.0; `exists` on a repository from 0.3.18 (absent from 0.3.17's declarations).
    exist: method("exists", "boolean", `${REPOSITORY}; ${ABSENT_IN_1}`, {
      argument: OPTIONS,
      until: "1.0.0",
    }),
    exists: method("exists", "boolean", EXISTS_ADDED, { argument: OPTIONS, since: "0.3.18" }),
    extend: method("none", "other", REPOSITORY),
  },
  EntityManager: {
    ...repositoryMethods(MANAGER),
    exists: method("exists", "boolean", MANAGER, { argument: OPTIONS }),
    transaction: method("transaction", "other", MANAGER),
    getRepository: method("none", "repository", MANAGER),
    getTreeRepository: method("none", "repository", MANAGER),
    getMongoRepository: method("none", "repository", MANAGER),
    getCustomRepository: method("none", "repository", MANAGER, { until: "1.0.0" }),
    withRepository: method("none", "repository", MANAGER),
    release: method("none", "other", MANAGER),
  },
  TreeRepository: {
    findTrees: method("load", "entities", TREE),
    findRoots: method("load", "entities", TREE),
    findDescendants: method("load", "entities", TREE),
    findDescendantsTree: method("load", "entity", TREE),
    findAncestors: method("load", "entities", TREE),
    findAncestorsTree: method("load", "entity", TREE),
    countDescendants: method("count", "count", TREE),
    countAncestors: method("count", "count", TREE),
    createDescendantsQueryBuilder: method("builder", "other", TREE),
    createAncestorsQueryBuilder: method("builder", "other", TREE),
  },
  QueryBuilder: {
    ...chainMethods(BUILDER),
    ...textMethods(BUILDER),
    // Declared here and not redeclared by `SelectQueryBuilder`; the write builders declare their own.
    execute: method("raw", "raw", BUILDER),
    insert: method("builder", "other", BUILDER, { step: { kind: "write" } }),
    update: method("builder", "other", BUILDER, { step: { kind: "write" } }),
    delete: method("builder", "other", BUILDER, { step: { kind: "write" } }),
    softDelete: method("builder", "other", BUILDER, { step: { kind: "write" } }),
    restore: method("builder", "other", BUILDER, { step: { kind: "write" } }),
    relation: method("builder", "other", BUILDER, { step: { kind: "write" } }),
  },
  SelectQueryBuilder: {
    ...chainMethods(SELECT),
    ...textMethods(SELECT),
    getOne: method("load", "entity", SELECT),
    getOneOrFail: method("load", "entity", SELECT),
    getMany: method("load", "entities", SELECT),
    getManyAndCount: method("load", "entities-and-count", SELECT),
    getRawOne: method("raw", "raw", SELECT),
    getRawMany: method("raw", "raw", SELECT),
    getRawAndEntities: method("raw", "raw", SELECT),
    stream: method("raw", "raw", SELECT),
    getCount: method("count", "count", SELECT),
    getExists: method("exists", "boolean", SELECT),
  },
  InsertQueryBuilder: writeBuilder(`${D017}, query-builder/InsertQueryBuilder.d.ts`),
  UpdateQueryBuilder: writeBuilder(`${D017}, query-builder/UpdateQueryBuilder.d.ts`),
  DeleteQueryBuilder: writeBuilder(`${D017}, query-builder/DeleteQueryBuilder.d.ts`),
  SoftDeleteQueryBuilder: writeBuilder(`${D017}, query-builder/SoftDeleteQueryBuilder.d.ts`),
  RelationQueryBuilder: {
    of: method("builder", "other", `${D017}, query-builder/RelationQueryBuilder.d.ts`),
    loadOne: method("load", "entity", `${D017}, query-builder/RelationQueryBuilder.d.ts`),
    loadMany: method("load", "entities", `${D017}, query-builder/RelationQueryBuilder.d.ts`),
    set: method("write", "other", `${D017}, query-builder/RelationQueryBuilder.d.ts`),
    add: method("write", "other", `${D017}, query-builder/RelationQueryBuilder.d.ts`),
    remove: method("write", "other", `${D017}, query-builder/RelationQueryBuilder.d.ts`),
    addAndRemove: method("write", "other", `${D017}, query-builder/RelationQueryBuilder.d.ts`),
  },
  DataSource: {
    query: method("raw", "raw", DATA_SOURCE),
    sql: method("raw", "raw", ADDED_0324, { since: "0.3.24" }),
    createQueryBuilder: method("builder", "other", DATA_SOURCE, { step: { kind: "new" } }),
    transaction: method("transaction", "other", DATA_SOURCE),
    getRepository: method("none", "repository", DATA_SOURCE),
    getTreeRepository: method("none", "repository", DATA_SOURCE),
    getMongoRepository: method("none", "repository", DATA_SOURCE),
    getCustomRepository: method("none", "repository", DATA_SOURCE, { until: "1.0.0" }),
    createQueryRunner: method("none", "other", DATA_SOURCE),
    createEntityManager: method("none", "other", DATA_SOURCE),
    getMetadata: method("none", "other", DATA_SOURCE),
    hasMetadata: method("none", "other", DATA_SOURCE),
    getManyToManyMetadata: method("none", "other", DATA_SOURCE),
    setOptions: method("none", "other", DATA_SOURCE),
    initialize: method("none", "other", DATA_SOURCE),
    connect: method("none", "other", DATA_SOURCE),
    destroy: method("none", "other", DATA_SOURCE),
    close: method("none", "other", DATA_SOURCE),
    synchronize: method("write", "other", DATA_SOURCE),
    dropDatabase: method("write", "other", DATA_SOURCE),
    runMigrations: method("write", "other", DATA_SOURCE),
    undoLastMigration: method("write", "other", DATA_SOURCE),
    showMigrations: method("raw", "boolean", DATA_SOURCE),
  },
  QueryRunner: {
    query: method("raw", "raw", RUNNER),
    sql: method("raw", "raw", ADDED_0324, { since: "0.3.24" }),
    connect: method("none", "other", RUNNER),
    release: method("none", "other", RUNNER),
    startTransaction: method("transaction", "other", RUNNER),
    commitTransaction: method("transaction", "other", RUNNER),
    rollbackTransaction: method("transaction", "other", RUNNER),
  },
};

/** The fact of a method declared in `owner`, or undefined when the table does not hold it. */
export function methodFact(owner: string | undefined, name: string): MethodFact | undefined {
  if (owner === undefined) return undefined;
  const methods = METHODS[owner];
  return methods === undefined ? undefined : methods[name];
}

/** The SQL dialect of a driver, as far as the rules need it. */
export type Dialect =
  "postgres" | "mysql" | "sqlite" | "mssql" | "oracle" | "sap" | "spanner" | "mongodb";

export type DriverFact = {
  readonly dialect: Dialect;
  /** It runs SQL: the SQL rules read its queries. */
  readonly relational: boolean;
  /**
   * `ON CONFLICT (columns)` must name exactly the columns of a unique constraint, or the database
   * rejects the statement (PostgreSQL error 42P10, measured on PostgreSQL 16).
   */
  readonly conflictTargetMustBeUnique: boolean;
  /** Its `timestamp` type stores no time zone (PostgreSQL's `timestamp without time zone`). */
  readonly timestampWithoutTimeZone: boolean;
  readonly evidence: string;
};

const DRIVER_LIST = `${D017}, driver/types/DatabaseType.d.ts`;

function driver(dialect: Dialect, measured = false): DriverFact {
  const postgres = dialect === "postgres" && measured;
  return {
    dialect,
    relational: dialect !== "mongodb",
    conflictTargetMustBeUnique: postgres,
    timestampWithoutTimeZone: postgres,
    evidence: postgres
      ? `${DRIVER_LIST}; measured on PostgreSQL 16 with TypeORM 0.3.17`
      : DRIVER_LIST,
  };
}

/**
 * The drivers, by the `type` of a data source's options. Only PostgreSQL was measured: the
 * behaviours other drivers may share (CockroachDB's `timestamp`) are not claimed for them.
 */
export const DRIVERS: Readonly<Record<string, DriverFact>> = {
  postgres: driver("postgres", true),
  "aurora-postgres": driver("postgres", true),
  cockroachdb: driver("postgres"),
  mysql: driver("mysql"),
  mariadb: driver("mysql"),
  "aurora-mysql": driver("mysql"),
  sqlite: driver("sqlite"),
  "better-sqlite3": driver("sqlite"),
  sqljs: driver("sqlite"),
  capacitor: driver("sqlite"),
  cordova: driver("sqlite"),
  "react-native": driver("sqlite"),
  nativescript: driver("sqlite"),
  expo: driver("sqlite"),
  mssql: driver("mssql"),
  oracle: driver("oracle"),
  sap: driver("sap"),
  spanner: driver("spanner"),
  mongodb: driver("mongodb"),
};

/** What a `where` value of `undefined` or `null` does: dropped, an error, or `IS NULL`. */
export type WhereSetting = "ignore" | "throw" | "sql-null";

/** A behaviour that changes by version: the versions it holds for (a semver range), and why. */
export type VersionRule = { readonly range: string; readonly evidence: string };

/** The behaviours the rules read that change between TypeORM versions. */
export const VERSION_RULES = {
  /**
   * Before 0.3, `findOne(id)` and `findOneOrFail(id)` take an id, the conditions or the options
   * first, and an `undefined` id gives the first row; a condition with an `undefined` value is
   * compared with `NULL`.
   */
  legacyFind: {
    range: "<0.3.0",
    evidence: "typeorm 0.2.24 source, entity-manager/EntityManager.js (findOne)",
  },
  /** From 0.3.0, a `where` value of `undefined` or `null` drops its condition. */
  dropsWhereValues: {
    range: ">=0.3.0",
    evidence: "measured on TypeORM 0.3.17 with PostgreSQL 16",
  },
  /** From 0.3.27, `invalidWhereValuesBehavior` sets what such a value does; `ignore` by default. */
  whereOption: {
    range: ">=0.3.27",
    evidence:
      "changelog 0.3.27: undefined and null behavior flags added; typeorm 0.3.28 source, query-builder/SelectQueryBuilder.js:2516-2530",
  },
  /**
   * From 1.0, the default of each setting is `throw`; `{ undefined: "ignore" }` or
   * `{ null: "ignore" }` drops the condition again.
   */
  whereThrowsByDefault: {
    range: ">=1.0.0",
    evidence:
      "typeorm 1.1.3 source, query-builder/SelectQueryBuilder.js:2614-2620; probe on PostgreSQL 16, 2026-11-21: every row",
  },
} as const satisfies Readonly<Record<string, VersionRule>>;

/** The default `invalidWhereValuesBehavior` of a version line. */
export const WHERE_DEFAULTS: Readonly<
  Record<"0.3.27" | "1.0", { readonly undefined: WhereSetting; readonly null: WhereSetting }>
> = {
  "0.3.27": { undefined: "ignore", null: "ignore" },
  "1.0": { undefined: "throw", null: "throw" },
};

/**
 * What a lock taken at the load does until the save. `heldForWrite`: the row is locked for writing
 * until the transaction ends (`SELECT … FOR UPDATE`), so it cannot go stale. `blocksConcurrentSave`:
 * a second request that loads and saves the same row waits or fails instead of overwriting.
 */
export type LockFact = {
  readonly heldForWrite: boolean;
  readonly blocksConcurrentSave: boolean;
  readonly evidence: string;
};

const LOCK_DOCS = "TypeORM docs, find options `lock`; PostgreSQL docs, explicit locking";

/** The lock modes of `lock: { mode }` and `setLock(mode)`. */
export const LOCKS: Readonly<Record<string, LockFact>> = {
  /**
   * Compares the version once, when the row is loaded; the `UPDATE` of the later `save` has no
   * version condition. Two requests that load the same version both pass and both save, and the
   * second overwrites the first. Measured with TypeORM 0.3.17 and 1.1.3 on PostgreSQL 16.
   */
  optimistic: {
    heldForWrite: false,
    blocksConcurrentSave: false,
    evidence:
      "probe on PostgreSQL 16 with TypeORM 0.3.17 and 1.1.3, 2026-11-21: both saves ran; typeorm 0.3.17 source, query-builder/SelectQueryBuilder.js:714-725",
  },
  pessimistic_write: { heldForWrite: true, blocksConcurrentSave: true, evidence: LOCK_DOCS },
  pessimistic_write_or_fail: {
    heldForWrite: true,
    blocksConcurrentSave: true,
    evidence: LOCK_DOCS,
  },
  pessimistic_partial_write: {
    heldForWrite: true,
    blocksConcurrentSave: true,
    evidence: LOCK_DOCS,
  },
  // `FOR SHARE` and `FOR NO KEY UPDATE`: the second writer waits, or one fails with a deadlock.
  pessimistic_read: { heldForWrite: false, blocksConcurrentSave: true, evidence: LOCK_DOCS },
  for_no_key_update: { heldForWrite: false, blocksConcurrentSave: true, evidence: LOCK_DOCS },
  // `FOR KEY SHARE` only keeps the key from changing: another request may still update the row.
  for_key_share: {
    heldForWrite: false,
    blocksConcurrentSave: false,
    evidence: `${LOCK_DOCS}; typeorm 0.3.17 declarations, find-options/FindOneOptions.d.ts:62`,
  },
  dirty_read: { heldForWrite: false, blocksConcurrentSave: false, evidence: LOCK_DOCS },
};

/** The classes TypeORM creates a data source with (`new DataSource(options)`). */
export const DATA_SOURCE_CLASSES: ReadonlySet<string> = new Set(["DataSource", "Connection"]);

/** The functions that create a data source from options: `createConnection(options)` before 0.3. */
export const DATA_SOURCE_FUNCTIONS: ReadonlySet<string> = new Set(["createConnection"]);
