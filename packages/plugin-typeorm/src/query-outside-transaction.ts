import { defineRule } from "@stateward/core";
import type { Location, ProjectContext, RelatedLocation } from "@stateward/core";
import { summarize } from "./transactions.js";
import type { Call, FunctionSummary, Query, Source, Summary, Transaction } from "./transactions.js";

/** A source as the transaction sees it: a function's parameter is replaced by what it was given. */
type Resolved = "tx" | "global" | "unknown";

function resolve(source: Source, args: readonly Resolved[]): Resolved {
  switch (source.kind) {
    case "tx":
      return "tx";
    case "global":
      return "global";
    case "unknown":
      return "unknown";
    case "param":
      return args[source.index] ?? "unknown";
  }
}

/** A query reached from a transaction through calls: the query and the calls in between. */
type Reached = { query: Query; path: readonly Call[] };

/** What a function does as called with these arguments: queries outside, and what it cannot read. */
type Reach = { outside: Reached[]; unread: Reached[]; unreadCalls: Call[] };

type Walk = {
  functions: ReadonlyMap<string, FunctionSummary>;
  /** Functions on the current path, so a recursion ends. */
  active: Set<string>;
  memo: Map<string, Reach>;
};

function reach(walk: Walk, id: string, args: readonly Resolved[]): Reach {
  const key = `${id}(${args.join(",")})`;
  const known = walk.memo.get(key);
  if (known !== undefined) return known;
  const result: Reach = { outside: [], unread: [], unreadCalls: [] };
  const fn = walk.functions.get(id);
  if (fn === undefined || walk.active.has(key)) return result;
  walk.active.add(key);
  for (const query of fn.queries) {
    const source = resolve(query.source, args);
    if (source === "global") result.outside.push({ query, path: [] });
    if (source === "unknown") result.unread.push({ query, path: [] });
  }
  for (const call of fn.calls) {
    if (call.callee === null) {
      result.unreadCalls.push(call);
      continue;
    }
    const inner = reach(
      walk,
      call.callee,
      call.args.map((source) => resolve(source, args)),
    );
    const via = (found: Reached): Reached => ({ query: found.query, path: [call, ...found.path] });
    result.outside.push(...inner.outside.map(via));
    result.unread.push(...inner.unread.map(via));
    result.unreadCalls.push(...inner.unreadCalls);
  }
  walk.active.delete(key);
  walk.memo.set(key, result);
  return result;
}

/** The query written with the transaction's manager: `manager.getRepository(User).save(…)`. */
function withManager(query: Query, manager: string): string {
  switch (query.of) {
    case "repository":
      return query.entity === null
        ? `${manager}.withRepository(${query.receiver}).${query.method}(…)`
        : `${manager}.getRepository(${query.entity}).${query.method}(…)`;
    case "manager":
    case "data-source":
      return `${manager}.${query.method}(…)`;
  }
}

function headline(query: Query, tx: Transaction): string {
  const started = `the transaction started at line ${String(tx.line)}`;
  return query.access === "write"
    ? `\`${query.text}\` runs outside ${started}, so it is not rolled back with it`
    : `\`${query.text}\` does not see the writes of ${started} and takes a second connection`;
}

/** A write outside the transaction is an error; a read is a warning: it loses no data. */
function severityOf(query: Query): { severity?: "warning" } {
  return query.access === "read" ? { severity: "warning" } : {};
}

/**
 * Reports a query that runs outside the transaction; when what it runs is not read (a method the
 * facts table does not hold, SQL that is not read), it is "not checked": whether it writes, and so
 * whether it should be rolled back, is not known.
 */
function reportOutside(
  ctx: ProjectContext,
  query: Query,
  tx: Transaction,
  found: { hint: string; location: Location; related: RelatedLocation[] },
): void {
  if (query.access === "unread") {
    ctx.unknown({
      message: `not checked: whether \`${query.text}\` writes outside the transaction at line ${String(tx.line)}: ${query.accessWhy ?? "what it runs is not read"}`,
      hint: found.hint,
      location: found.location,
    });
    return;
  }
  ctx.report({ message: headline(query, tx), ...severityOf(query), ...found });
}

function related(reached: Reached): RelatedLocation[] {
  return [
    ...reached.path.slice(1).map((call) => ({
      location: call.location,
      message: `\`${call.text}\` is called here`,
    })),
    { location: reached.query.location, message: `\`${reached.query.text}\` runs here` },
  ];
}

function unreadQuery(ctx: ProjectContext, query: Query, tx: Transaction, at: Location): void {
  ctx.unknown({
    message: `not checked: whether \`${query.text}\` runs in the transaction started at line ${String(tx.line)}: where \`${query.receiver}\` comes from cannot be read`,
    hint: `use the transaction's manager: \`${withManager(query, tx.manager)}\``,
    location: at,
  });
}

function keyOf(location: Location): string {
  return `${location.file}:${String(location.start)}`;
}

function checkCall(ctx: ProjectContext, walk: Walk, tx: Transaction, call: Call): void {
  if (call.callee === null) {
    ctx.unknown({
      message: `not checked: whether \`${call.text}\` queries outside the transaction at line ${String(tx.line)}: its body cannot be read`,
      hint: `if it queries, pass it \`${tx.manager}\``,
      location: call.location,
    });
    return;
  }
  const args = call.args.map((source) => resolve(source, []));
  const found = reach(walk, call.callee, args);
  // The queries that use the transaction once every argument is its manager: those the call
  // reaches through what it passes, so the fix is at the argument.
  const withTx = reach(
    walk,
    call.callee,
    args.map((source) => (source === "global" ? "tx" : source)),
  );
  const stillOutside = new Set(withTx.outside.map((reached) => keyOf(reached.query.location)));
  const passed = call.argTexts.filter((_, index) => args[index] === "global");
  const seen = new Set<string>();
  for (const reached of found.outside) {
    const key = keyOf(reached.query.location);
    if (seen.has(key)) continue;
    seen.add(key);
    const viaArgument = !stillOutside.has(key) && passed[0] !== undefined;
    reportOutside(ctx, reached.query, tx, {
      hint: viaArgument
        ? `pass \`${tx.manager}\` to \`${call.name}\` in place of \`${passed[0] ?? ""}\``
        : `pass \`${tx.manager}\` to \`${call.name}\` and use it there: \`${withManager(reached.query, tx.manager)}\``,
      location: call.location,
      related: related({ query: reached.query, path: [call, ...reached.path] }),
    });
  }
  for (const reached of found.unread) unreadQuery(ctx, reached.query, tx, call.location);
  for (const inner of found.unreadCalls) {
    ctx.unknown({
      message: `not checked: whether \`${inner.text}\`, called from \`${call.text}\`, queries outside the transaction at line ${String(tx.line)}: its body cannot be read`,
      hint: `if it queries, pass it \`${tx.manager}\``,
      location: call.location,
    });
  }
}

function checkTransaction(ctx: ProjectContext, walk: Walk, tx: Transaction): void {
  for (const query of tx.queries) {
    const source = resolve(query.source, []);
    if (source === "global") {
      reportOutside(ctx, query, tx, {
        hint: `use the transaction's manager: \`${withManager(query, tx.manager)}\``,
        location: query.location,
        related: [{ location: tx.location, message: "the transaction starts here" }],
      });
    } else if (source === "unknown") {
      unreadQuery(ctx, query, tx, query.location);
    }
  }
  for (const call of tx.calls) checkCall(ctx, walk, tx, call);
}

const EXPLAIN = `# typeorm/query-outside-transaction

\`this.audits.save(…)\` below stays saved when the update after it fails and the transaction rolls back.

\`\`\`ts example-bad
import { Column, DataSource, Entity, PrimaryGeneratedColumn, Repository } from "typeorm";

@Entity()
export class Audit {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "text" })
  message!: string;
}

export class AuditService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audits: Repository<Audit>,
  ) {}

  async close(message: string) {
    await this.dataSource.transaction(async (manager) => {
      await this.audits.save({ message });
      await manager.query("update account set closed = true");
    });
  }
}
\`\`\`

Run every query of the transaction through its manager:

\`\`\`ts example-good
import { Column, DataSource, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity()
export class Audit {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "text" })
  message!: string;
}

export class AuditService {
  constructor(private readonly dataSource: DataSource) {}

  async close(message: string) {
    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(Audit).save({ message });
      await manager.query("update account set closed = true");
    });
  }
}
\`\`\`

There is no quick fix: a function called from the transaction may need the manager as a parameter.

## Why it matters

A PostgreSQL transaction belongs to one connection. Inside \`dataSource.transaction(async (manager) => …)\`, only \`manager\` and what it gives (\`manager.getRepository(User)\`) use that connection. An injected repository, \`dataSource.manager\` and \`dataSource.query\` take another connection from the pool: their writes stay after a rollback, and with a pool of one connection they wait for the connection the transaction holds. Measured on TypeORM 0.3.17 with PostgreSQL 16: three of four writes stayed after the callback threw.

A write (\`save\`, \`insert\`, \`update\`, \`delete\`, a query builder's \`insert()\` or \`update()\`, \`query()\` with SQL other than a \`SELECT\`) is an error. A read (\`find…\`, \`count…\`, a query builder's \`getMany()\`, \`query("select …")\`) is a warning: it loses no data, but it does not see the transaction's writes and holds a second connection. What a method does comes from the pack's facts table of TypeORM's methods; a method the table does not hold is never taken for a write.

It reads the callbacks of \`transaction(…)\` on a data source or an entity manager, and the code between \`queryRunner.startTransaction()\` and its commit or rollback, where the manager is \`queryRunner.manager\`. It follows calls into the project's functions, in any file, and reports the call with the query it reaches. A function that takes the manager as a parameter is checked with what the transaction passes it. TypeORM's classes and methods are recognised by their declaration in \`typeorm\`.

The pack is experimental: its findings have not yet been measured on enough real projects.

## When it says “not checked”

- a repository or manager comes from a place the rule cannot follow: a factory's result, a \`let\`, a property of a parameter;
- a function called in the transaction has no body to read (an interface method, a function passed in);
- the transaction's callback is neither written in the call nor a function of the project;
- a query outside the transaction whose effect is not read: a method the facts table does not hold, SQL that is not written in the call, or a query builder kept in a variable.

## What it does not catch

- \`typeorm-transactional\` and other wrappers that start a transaction in a decorator;
- a write on the manager after the callback has returned (TypeORM throws there);
- static methods of \`BaseEntity\`.

## Turn it on or off

\`\`\`ts
rules: { "typeorm/query-outside-transaction": "off" } // or "warning"
\`\`\`
`;

export const queryOutsideTransaction = defineRule<Summary>({
  kind: "project",
  meta: {
    description:
      "A query inside a TypeORM transaction that does not go through the transaction's manager: an injected repository, `dataSource.manager` or `dataSource.query`. It runs on another connection, so a rollback does not undo it.",
    summary: "a query in a TypeORM transaction that does not use the transaction's manager",
    defaultSeverity: "error",
    tier: "core",
    group: "queries",
    explain: EXPLAIN,
  },
  summarize,
  check(summaries, ctx) {
    const functions = new Map<string, FunctionSummary>();
    for (const summary of summaries.values()) {
      for (const fn of summary.functions) functions.set(fn.id, fn);
    }
    const walk: Walk = { functions, active: new Set(), memo: new Map() };
    for (const summary of summaries.values()) {
      for (const unread of summary.unread) ctx.unknown(unread);
      for (const tx of summary.transactions) checkTransaction(ctx, walk, tx);
    }
  },
});
