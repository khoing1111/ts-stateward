import { defineRule } from "@stateward/core";
import ts from "@stateward/core/typescript";
import type { FileContext } from "@stateward/core";
import { flowsOf } from "./builders.js";
import type { Flow, Step } from "./builders.js";
import { joinsMany, relationsOf } from "./entities.js";
import {
  entityClassOfType,
  entityText,
  entityTypeOf,
  literalText,
  oneLine,
  unwrapped,
} from "./typeorm.js";

/**
 * Whether a step is a join that multiplies the rows SQL counts (the facts table): with the joined
 * entity selected or not, a join to a list gives one row per related entity.
 */
function isJoin(step: Step): boolean {
  const kind = step.fact?.step;
  return kind?.kind === "join" && !kind.maps;
}

/** A join of the flow: its step, path (`user.orders`) and alias. */
type Join = { step: Step; path: string; alias: string | undefined };

type JoinsRead = { kind: "read"; joins: Join[] } | { kind: "unread"; node: ts.Node };

function joinsOf(steps: readonly Step[]): JoinsRead {
  const joins: Join[] = [];
  for (const step of steps) {
    if (step.builder !== "SelectQueryBuilder" || !isJoin(step)) continue;
    const [target, aliasArgument] = step.call.arguments;
    const alias = aliasArgument === undefined ? undefined : literalText(unwrapped(aliasArgument));
    const path = target === undefined ? undefined : literalText(unwrapped(target));
    if (path === undefined || !/^[\w$]+\.[\w$]+$/.test(path)) {
      return { kind: "unread", node: target ?? step.name };
    }
    joins.push({ step, path, alias });
  }
  return { kind: "read", joins };
}

/** The number a `limit(10)` is given, or its code: `pageSize`. */
function amountText(step: Step): { text: string; count: number | undefined } {
  const [first] = step.call.arguments;
  if (first === undefined) return { text: "…", count: undefined };
  const bare = unwrapped(first);
  if (ts.isNumericLiteral(bare)) return { text: bare.text, count: Number(bare.text) };
  return { text: oneLine(first), count: undefined };
}

/** Resolves the entity each alias of the flow stands for, joining from the main alias. */
function aliasClasses(
  ctx: FileContext,
  main: { alias: string; cls: ts.ClassDeclaration },
  joins: readonly Join[],
): Map<string, ts.ClassDeclaration | undefined> {
  const classes = new Map<string, ts.ClassDeclaration | undefined>([[main.alias, main.cls]]);
  for (const join of joins) {
    const [from, property] = join.path.split(".");
    const owner = from === undefined ? undefined : classes.get(from);
    const relation =
      owner === undefined || property === undefined
        ? undefined
        : relationsOf(ctx, owner).get(property);
    if (join.alias !== undefined) classes.set(join.alias, relation?.target);
  }
  return classes;
}

function checkFlow(ctx: FileContext, flow: Flow): void {
  const steps = flow.segments.flatMap((segment) => segment.steps);
  const limit = steps.find(
    (step) => step.builder === "SelectQueryBuilder" && step.method === "limit",
  );
  const offset = steps.find(
    (step) => step.builder === "SelectQueryBuilder" && step.method === "offset",
  );
  const paged = limit ?? offset;
  if (paged === undefined) return;
  // `getRawMany()` returns the joined rows themselves: a limit on them is what it says.
  // The reads that turn the rows into entities, where joined rows are folded together.
  if (!steps.some((step) => step.fact?.effect === "load")) return;
  const read = joinsOf(steps);
  const called = `\`.${paged.method}(${amountText(paged).text})\``;
  const queryAlias = flow.segments.find((segment) => segment.fresh)?.alias;
  if (read.kind === "unread") {
    ctx.unknown({
      message: `not checked: whether ${called} counts joined rows: a join is not a string literal`,
      hint: `write the join's path as a string literal of the alias and the relation${
        queryAlias === undefined ? "" : `: \`"${queryAlias}.…"\``
      }`,
      node: read.node,
    });
    return;
  }
  if (read.joins.length === 0) return;
  const alias = flow.segments.find((segment) => segment.fresh)?.alias;
  const cls = entityClassOfType(ctx.types, paged.call);
  const typed = entityTypeOf(ctx.types, paged.call);
  const name = typed === undefined ? undefined : typed.kind === "class" ? typed.name : typed.text;
  if (alias === undefined || cls === undefined) {
    ctx.unknown({
      message: `not checked: whether ${called} counts joined rows: ${
        cls === undefined
          ? name === undefined
            ? "the builder's entity is not a class of the project"
            : `the entity \`${name}\` is not a class of the project`
          : "the builder is created in another function"
      }`,
      hint: "page with `.take(…)` and `.skip(…)`, which count entities, when the query joins a list",
      node: paged.name,
    });
    return;
  }
  const classes = aliasClasses(ctx, { alias, cls }, read.joins);
  for (const join of read.joins) {
    const [from, property] = join.path.split(".");
    const owner = from === undefined ? undefined : classes.get(from);
    const relation =
      owner === undefined || property === undefined
        ? undefined
        : relationsOf(ctx, owner).get(property);
    if (relation === undefined) {
      ctx.unknown({
        message: `not checked: whether ${called} counts joined rows: \`${join.path}\` is not a relation of an entity of the project`,
        hint: "join through a relation declared on the entity",
        node: join.step.call.arguments[0] ?? join.step.name,
      });
      return;
    }
    if (!joinsMany(relation)) continue;
    const entity = entityText(owner?.name?.text);
    const amount = amountText(paged);
    const counted = `${called} counts joined rows, so`;
    const name = `\`${relation.property}\``;
    let headline: string;
    if (amount.count === 1) {
      headline =
        paged.method === "limit"
          ? `${counted} the ${entity} it returns has only 1 of its ${name}`
          : `${counted} it skips 1 of the ${name}, not 1 ${entity}`;
    } else {
      // An example below the limit, so the sentence holds for a small limit too.
      const per = amount.count === undefined || amount.count > 5 ? 5 : amount.count - 1;
      const of = amount.count === undefined ? `\`${amount.text}\`` : `the ${amount.text}`;
      headline = `${counted} one ${entity} with ${String(per)} ${name} uses ${String(per)} of ${of}`;
    }
    const take = limit === undefined ? "…" : amountText(limit).text;
    const skip = offset === undefined ? "…" : amountText(offset).text;
    ctx.report({
      message: headline,
      hint: `use \`.take(${take})\` and \`.skip(${skip})\`, which page by \`${cls.name?.text ?? entity}\``,
      node: paged.name,
      related: [{ node: join.step.name, message: `\`${join.path}\` joins a list` }],
    });
    return;
  }
}

const EXPLAIN = `# typeorm/limit-counts-joined-rows

\`firstUsers\` asks for 10 rows of users joined with their orders, so it returns fewer than 10 users.

\`\`\`ts example-bad
import { Column, Entity, ManyToOne, OneToMany, PrimaryGeneratedColumn, Repository } from "typeorm";

@Entity()
export class User {
  @PrimaryGeneratedColumn()
  id!: number;

  @OneToMany(() => Order, (order) => order.user)
  orders!: Order[];
}

@Entity()
export class Order {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "int" })
  total!: number;

  @ManyToOne(() => User, (user) => user.orders)
  user!: User;
}

export function firstUsers(users: Repository<User>) {
  return users
    .createQueryBuilder("user")
    .leftJoinAndSelect("user.orders", "order")
    .orderBy("user.id")
    .limit(10)
    .getMany();
}
\`\`\`

Page with \`take\` and \`skip\`, which TypeORM applies to the users:

\`\`\`ts example-good
import { Column, Entity, ManyToOne, OneToMany, PrimaryGeneratedColumn, Repository } from "typeorm";

@Entity()
export class User {
  @PrimaryGeneratedColumn()
  id!: number;

  @OneToMany(() => Order, (order) => order.user)
  orders!: Order[];
}

@Entity()
export class Order {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "int" })
  total!: number;

  @ManyToOne(() => User, (user) => user.orders)
  user!: User;
}

export function firstUsers(users: Repository<User>) {
  return users
    .createQueryBuilder("user")
    .leftJoinAndSelect("user.orders", "order")
    .orderBy("user.id")
    .take(10)
    .getMany();
}
\`\`\`

There is no quick fix: \`take\` runs a second query for the ids of the page, which costs one more round trip.

## Why it matters

TypeORM's documentation of \`take\` and \`skip\`: "\`take\` and \`skip\` may look like we are using \`limit\` and \`offset\`, but they aren't. \`limit\` and \`offset\` may not work as you expect once you have more complicated queries with joins or subqueries." Measured on TypeORM 0.3.17 with PostgreSQL 16, four users with five orders each: \`.leftJoinAndSelect("user.orders", "order").limit(10)\` returned 2 users; \`.take(2)\` returned 2 users with all their orders; \`.offset(5)\` skipped the first user, not five; a \`leftJoin("user.orders", "order")\` that selected nothing with \`.limit(3)\` returned 1 user. A many-to-one join with \`.limit(3)\` returned 3 orders, as asked.

It reads query builder chains, and builders held in a variable in the same function, with \`limit\` or \`offset\` and a \`leftJoinAndSelect\`, \`innerJoinAndSelect\`, \`leftJoin\` or \`innerJoin\`: a join that selects nothing (to filter by the relation) multiplies the rows SQL counts too. The relation's kind is read from its decorator (\`@OneToMany\`, \`@ManyToMany\`) on the entity, and a join from a joined alias (\`"order.items"\`) is followed to its entity. The chain must read entities (\`getMany\`, \`getOne\`, \`getOneOrFail\`, \`getManyAndCount\`); with \`getRawMany\` the limit counts the rows it returns. Many-to-one and one-to-one joins are not reported.

The pack is experimental: its findings have not yet been measured on enough real projects.

## When it says “not checked”

- a join's path is not a string literal, or is not \`alias.property\`;
- the builder's entity is not a class of the project, or the builder is created in another function;
- the joined property is not a relation declared on an entity of the project.

## What it does not catch

- \`LIMIT\` written in the SQL of \`query()\` or \`getRawMany()\`;
- joins added in another function the builder is passed to.

## Turn it on or off

\`\`\`ts
rules: { "typeorm/limit-counts-joined-rows": "off" } // or "warning"
\`\`\`
`;

export const limitCountsJoinedRows = defineRule({
  kind: "file",
  meta: {
    description:
      "A query builder that joins a one-to-many or many-to-many relation and pages with `.limit()` or `.offset()`: SQL counts the joined rows, so a page holds fewer entities than asked.",
    summary: "`.limit()` or `.offset()` on a query that joins a list, which counts joined rows",
    defaultSeverity: "error",
    tier: "core",
    group: "queries",
    explain: EXPLAIN,
  },
  check(ctx) {
    for (const flow of flowsOf(ctx)) checkFlow(ctx, flow);
  },
});
