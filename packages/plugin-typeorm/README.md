# @stateward/plugin-typeorm

The `typeorm` pack of [stateward](https://github.com/khoing1111/ts-stateward#readme), for TypeORM. It finds a `where` value that can be `undefined` or `null`, or an array that can be empty (TypeORM drops the condition and returns every row), a page (`take`, `skip`, `limit`) with no order or an order that does not end with a unique column, a query inside a transaction that does not use the transaction's manager, a write to a `@VersionColumn` entity that does not compare the version, a PostgreSQL `timestamp` column, whose value shifts with the reader's time zone, `.limit()` on a query that joins a list, an `upsert` with no unique constraint on its conflict columns, a relation read but not loaded, and `synchronize: true`. Two add-ons, off until listed in `addons`, report a column read, changed and saved without a lock (`typeorm/lost-update`) and a query in a loop over another query's rows (`typeorm/query-in-loop`, N+1 queries).

The pack is experimental: its findings have not yet been measured on enough real projects. It reads the TypeORM version the project installs, and says "not checked" where it cannot read the code.

## Contents

- [Turn it on](#turn-it-on)
- [Rules](#rules)

<!-- generated:setup -->

## Turn it on

```bash
npm install --save-dev stateward @stateward/plugin-typeorm
```

```ts
// stateward.config.ts
import { defineConfig } from "stateward";
import { typeorm } from "@stateward/plugin-typeorm";

export default defineConfig({
  plugins: [typeorm()],
  preset: "recommended", // or "strict"
});
```

`npx stateward init` writes this for you. A preset turns on the core and coverage rules; without one
no rule is on.

One rule's severity (`error`, `warning`, `info` or `off`), and its options, go under `rules`:

```ts
rules: {
  "typeorm/timestamp-without-time-zone": "warning",
},
```

Add-on rules stay off until you list their add-on:

```ts
addons: ["typeorm/lost-update", "typeorm/query-in-loop", "typeorm/unstable-page-order", "typeorm/where-condition-dropped"],
```

- `typeorm/lost-update`: `lost-update`
- `typeorm/query-in-loop`: `query-in-loop`
- `typeorm/unstable-page-order`: `unstable-page-order`
- `typeorm/where-condition-dropped`: `where-condition-dropped`

Every key of the config: [config.md](https://github.com/khoing1111/ts-stateward/blob/main/docs/user/config.md).

<!-- /generated:setup -->

<!-- generated:rules -->

## Rules

| Rule | What it finds | Details | Kind | `recommended` | `strict` |
| --- | --- | --- | --- | --- | --- |
| [timestamp-without-time-zone](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/typeorm/timestamp-without-time-zone.md) | a PostgreSQL `timestamp` column, whose value shifts with the reader's time zone | A PostgreSQL column of type `timestamp`, which stores no time zone: `type: "timestamp"`, and the date columns without a `type`. Its value shifts with the time zone of the process that reads it. | Core | warning | warning |
| [synchronize-enabled](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/typeorm/synchronize-enabled.md) | a TypeORM data source with `synchronize: true`, which can drop columns on start | `synchronize: true` in the options of a TypeORM data source outside test files: TypeORM changes the schema to match the entities on every start, and drops columns they no longer declare, with their data. | Core | error | error |
| [limit-counts-joined-rows](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/typeorm/limit-counts-joined-rows.md) | `.limit()` or `.offset()` on a query that joins a list, which counts joined rows | A query builder that joins a one-to-many or many-to-many relation and pages with `.limit()` or `.offset()`: SQL counts the joined rows, so a page holds fewer entities than asked. | Core | error | error |
| [query-outside-transaction](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/typeorm/query-outside-transaction.md) | a query in a TypeORM transaction that does not use the transaction's manager | A query inside a TypeORM transaction that does not go through the transaction's manager: an injected repository, `dataSource.manager` or `dataSource.query`. It runs on another connection, so a rollback does not undo it. | Core | error | error |
| [relation-not-loaded](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/typeorm/relation-not-loaded.md) | a relation read on an entity loaded without it, which is `undefined` | A relation property read on an entity that the same function loaded without that relation (no `relations` entry or join, not `eager`): TypeORM leaves it `undefined`, though its type says it is there. | Core | error | error |
| [upsert-without-unique-constraint](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/typeorm/upsert-without-unique-constraint.md) | an `upsert` whose conflict columns have no unique constraint, which PostgreSQL rejects | An `upsert` or `.orUpdate()` whose conflict columns are not exactly the columns of a unique constraint, or an `orUpdate` given a property name for a column named otherwise: PostgreSQL rejects the statement. | Core | error | error |
| [write-ignores-version-column](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/typeorm/write-ignores-version-column.md) | a write to a versioned entity that does not compare its `@VersionColumn` | A write to an entity with `@VersionColumn` that does not compare the version: a `save` of an entity loaded and changed without a pessimistic write lock, or an `update` whose condition has no version. A stale copy then overwrites newer changes. | Core | error | error |
| [lost-update](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/typeorm/lost-update.md) | a column read, changed and saved without a lock, which a concurrent save overwrites (heuristic) | A column of an entity loaded without a lock, changed from its loaded value (`account.balance += amount`) and saved: a concurrent request that loaded the same row overwrites the change. | Add-on `lost-update` | warning | warning |
| [query-in-loop](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/typeorm/query-in-loop.md) | a read query in a loop over another query's rows (N+1 queries) (heuristic) | A read query in a loop over the result of another query, filtered by each item: one query per item (N+1 queries) where one query with `In(…)` or a join would do. | Add-on `query-in-loop` | warning | warning |
| [unstable-page-order](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/typeorm/unstable-page-order.md) | a paged TypeORM query with no order, or an order that does not end with a unique column | A TypeORM query that returns a page (`take`, `skip`, `limit` or `offset`) with no order, or with an order whose last column is not unique: the database returns rows in no fixed order, so pages can repeat or skip rows. | Add-on `unstable-page-order` | warning | warning |
| [where-condition-dropped](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/typeorm/where-condition-dropped.md) | a TypeORM query whose `where` loses a condition when a value is `undefined` or `null`, or has none when an array is empty | A `find` or `findOneBy` whose `where` has a value that can be `undefined` or `null`, or is an array that can be empty: TypeORM drops that condition, so the query matches more rows than written, up to every row of the table. | Add-on `where-condition-dropped` | error | error |

**Core** rules are on in every preset. **Coverage** rules point at code whose types do not say
enough for stateward to check it; they are info under `recommended` and errors under `strict`.
**Convention** rules check a team convention, not a fact about the code: they stay off until the
config sets `conventions: true` or names the rule under `rules`; a convention rule that reads only what the project states is on, and silent until the project states something. **Add-on** rules stay off until
you list their add-on in `addons`. The table shows the severity of both once they are on. A rule marked (heuristic) judges from patterns in the code, not only from types, so
it can be wrong and is never an error unless you make it one.

Each rule's page shows an example with what stateward prints for it, the fix, why it matters, what it misses, and its options. The pack's page: [docs/packs/typeorm.md](https://github.com/khoing1111/ts-stateward/blob/main/docs/packs/typeorm.md). Every pack's rules: [the rules index](https://github.com/khoing1111/ts-stateward/blob/main/docs/rules/README.md).

<!-- /generated:rules -->
