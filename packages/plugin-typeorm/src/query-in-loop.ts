import { defineRule } from "@stateward/core";
import ts from "@stateward/core/typescript";
import type { FileContext } from "@stateward/core";
import { callbackBinding, idOf, loadedValues } from "./loads.js";
import type { Loaded } from "./loads.js";
import {
  heldArgument,
  literalText,
  objectLiteralOf,
  onManager,
  onRepositoryOrManager,
  oneLine,
  propertyOf,
  typeormCall,
  unwrapped,
  withExample,
} from "./typeorm.js";
import type { TypeormCall } from "./typeorm.js";

const CONDITIONS: ReadonlySet<string> = new Set(["where", "andWhere", "orWhere"]);

/** A loop over a loaded list: its body, the item as the code names it, and how to test a use of it. */
type Loop = {
  body: ts.Node;
  /** `user`, or `users[i]` in an index loop. */
  item: string;
  /** The parameter name the fix's `map` callback uses. */
  param: string;
  isItem: (node: ts.Expression) => boolean;
};

/** The parameter name for a list without a loop variable: `users` gives `user`. */
function singular(list: string): string {
  return list.endsWith("s") && list.length > 1 ? list.slice(0, -1) : "item";
}

/** The loops of a function over a loaded list `list`. */
function loopsOver(ctx: FileContext, list: Loaded): Loop[] {
  const loops: Loop[] = [];
  const isList = (node: ts.Expression): boolean => idOf(ctx, unwrapped(node)) === list.id;
  const visit = (node: ts.Node): void => {
    if (ts.isForOfStatement(node) && isList(node.expression)) {
      const declarations = node.initializer;
      const [first] = ts.isVariableDeclarationList(declarations) ? declarations.declarations : [];
      if (first !== undefined && ts.isIdentifier(first.name)) {
        const id = idOf(ctx, first.name);
        const name = first.name.text;
        loops.push({
          body: node.statement,
          item: name,
          param: name,
          isItem: (use) => id !== undefined && idOf(ctx, use) === id,
        });
      }
    } else if (ts.isForStatement(node)) {
      const counter = indexCounter(ctx, node, isList);
      if (counter !== undefined) {
        loops.push({
          body: node.statement,
          item: `${list.name}[${counter.name}]`,
          param: singular(list.name),
          isItem: (use) =>
            ts.isElementAccessExpression(use) &&
            isList(use.expression) &&
            idOf(ctx, unwrapped(use.argumentExpression)) === counter.id,
        });
      }
    } else if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      isList(node.expression.expression)
    ) {
      const method = node.expression.name.text;
      const binding = callbackBinding(node.arguments[0]);
      const callback = node.arguments[0];
      if (
        binding !== undefined &&
        callback !== undefined &&
        (method === "forEach" || method === "map" || method === "flatMap")
      ) {
        const id = idOf(ctx, binding);
        loops.push({
          body: callback,
          item: binding.text,
          param: binding.text,
          isItem: (use) => id !== undefined && idOf(ctx, use) === id,
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(list.scope);
  return loops;
}

/** The counter of `for (let i = 0; i < users.length; i++)`. */
function indexCounter(
  ctx: FileContext,
  loop: ts.ForStatement,
  isList: (node: ts.Expression) => boolean,
): { id: string; name: string } | undefined {
  const condition = loop.condition;
  if (
    condition === undefined ||
    !ts.isBinaryExpression(condition) ||
    condition.operatorToken.kind !== ts.SyntaxKind.LessThanToken ||
    !ts.isIdentifier(condition.left)
  ) {
    return undefined;
  }
  const bound = unwrapped(condition.right);
  if (!ts.isPropertyAccessExpression(bound) || bound.name.text !== "length") return undefined;
  if (!isList(bound.expression)) return undefined;
  const id = idOf(ctx, condition.left);
  return id === undefined ? undefined : { id, name: condition.left.text };
}

/** The first use of the item in `node`'s value: `user.id` (a property of it), in source order. */
function itemProperty(node: ts.Node, loop: Loop): ts.Expression | undefined {
  let found: ts.Expression | undefined;
  const visit = (child: ts.Node): void => {
    if (found !== undefined) return;
    if (ts.isPropertyAccessExpression(child)) {
      let root: ts.Expression = child;
      while (ts.isPropertyAccessExpression(root)) root = unwrapped(root.expression);
      if (loop.isItem(root)) {
        found = child;
        return;
      }
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

/** Whether `node` uses the item at all. */
function usesItem(node: ts.Node, loop: Loop): boolean {
  let found = false;
  const visit = (child: ts.Node): void => {
    if (found) return;
    if (ts.isExpression(child) && loop.isItem(child)) {
      found = true;
      return;
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

/** The text of `node` with `part` replaced by `replacement`, on one line. */
function replaced(node: ts.Node, part: ts.Node, replacement: string): string {
  const text = node.getText();
  const start = part.getStart() - node.getStart();
  const end = part.getEnd() - node.getStart();
  return `${text.slice(0, start)}${replacement}${text.slice(end)}`.replace(/\s+/g, " ").trim();
}

/** The values the item's property takes over the list: `users.map((user) => user.id)`. */
function mapped(list: Loaded, loop: Loop, value: ts.Expression): string {
  const access = oneLine(value);
  const path = access.slice(oneLine(itemRoot(value)).length);
  return `${list.name}.map((${loop.param}) => ${loop.param}${path})`;
}

function itemRoot(node: ts.Expression): ts.Expression {
  let root = node;
  while (ts.isPropertyAccessExpression(root)) root = unwrapped(root.expression);
  return root;
}

/** A query in a loop, with the fix that loads all its rows in one query. */
/** `fix`: the fix line's action and the code it shows, and the rest of the line. */
type Found = {
  at: ts.Node;
  text: string;
  fix: { action: string; code: string; rest: string };
};

const JOIN = ", or join the relation";

/** A repository or manager read whose condition takes a property of the item. */
function repositoryQuery(
  ctx: FileContext,
  found: TypeormCall,
  list: Loaded,
  loop: Loop,
): Found | undefined {
  const fact = found.fact;
  const held = heldArgument(found);
  if (!onRepositoryOrManager(found) || fact === undefined || held === undefined) return undefined;
  if (fact.effect !== "load" && fact.effect !== "count" && fact.effect !== "exists")
    return undefined;
  const entityArgument = onManager(found) ? found.call.arguments[0] : undefined;
  const bare = unwrapped(held.node);
  const byWhere = held.holds === "where";
  const options = byWhere ? undefined : objectLiteralOf(ctx.types, held.node);
  const whereProperty = options === undefined ? undefined : propertyOf(options, "where");
  const where = byWhere
    ? bare
    : whereProperty === undefined
      ? undefined
      : unwrapped(whereProperty.initializer);
  if (where === undefined || !ts.isObjectLiteralExpression(where)) return undefined;
  const value = itemProperty(where, loop);
  if (value === undefined) return undefined;
  const receiver = oneLine(found.receiver);
  const at = ts.isPropertyAccessExpression(found.call.expression)
    ? found.call.expression.name
    : found.call;
  const text = `${receiver}.${found.method}`;
  const column = ts.findAncestor(value, ts.isPropertyAssignment)?.name.getText();
  if (fact.effect !== "load") {
    if (column === undefined) return undefined;
    return {
      at,
      text,
      fix: {
        action: "count them in one query with a query builder",
        code: `.where("${column} IN (:...ids)").groupBy("${column}")`,
        rest: "",
      },
    };
  }
  // `find({ where, take })` keeps its other options; only the condition takes every item.
  const written = options ?? where;
  const condition = replaced(written, value, `In(${mapped(list, loop, value)})`);
  const method = byWhere ? "findBy" : "find";
  const target = entityArgument === undefined ? "" : `${oneLine(entityArgument)}, `;
  return {
    at,
    text,
    fix: {
      action: "load them in one query",
      code: `${receiver}.${method}(${target}${condition})`,
      rest: JOIN,
    },
  };
}

/** A query builder read whose condition's parameter is a property of the item. */
function builderQuery(found: TypeormCall, list: Loaded, loop: Loop): Found | undefined {
  const effect = found.fact?.effect;
  if (effect !== "load" && effect !== "count" && effect !== "exists" && effect !== "raw") {
    return undefined;
  }
  let node: ts.Expression = found.call;
  let start: ts.Expression | undefined;
  let fix: Found["fix"] | undefined;
  while (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const name = node.expression.name.text;
    if (name === "createQueryBuilder") start = node.expression.expression;
    if (CONDITIONS.has(name) && fix === undefined) {
      const [sql, parameters] = node.arguments;
      const text = sql === undefined ? undefined : literalText(unwrapped(sql));
      const object = parameters === undefined ? undefined : unwrapped(parameters);
      if (text !== undefined && object !== undefined && ts.isObjectLiteralExpression(object)) {
        for (const property of object.properties) {
          if (!ts.isPropertyAssignment(property)) continue;
          const key = property.name.getText();
          const value = unwrapped(property.initializer);
          const match = new RegExp(`\\s*=\\s*:${key}\\b`).exec(text);
          if (
            match === null ||
            !ts.isPropertyAccessExpression(value) ||
            !loop.isItem(itemRoot(value))
          ) {
            continue;
          }
          const condition = text.replace(match[0], ` IN (:...${key})`);
          fix = {
            action: "load them in one query",
            code: `.${name}("${condition}", { ${key}: ${mapped(list, loop, value)} })`,
            rest: JOIN,
          };
        }
      }
    }
    node = unwrapped(node.expression.expression);
  }
  if (fix === undefined || start === undefined) return undefined;
  const callee = found.call.expression;
  return {
    at: ts.isPropertyAccessExpression(callee) ? callee.name : found.call,
    text: `${oneLine(start)}.createQueryBuilder(…).${found.method}`,
    fix,
  };
}

function checkLoop(ctx: FileContext, list: Loaded, loop: Loop): void {
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node !== list.load.call) {
      const found = typeormCall(ctx, node);
      if (found !== undefined && usesItem(node, loop)) {
        const query =
          found.kind === "builder"
            ? builderQuery(found, list, loop)
            : repositoryQuery(ctx, found, list, loop);
        if (query !== undefined) {
          ctx.report({
            message: `\`${query.text}\` runs once per \`${loop.item}\` (N+1 queries)`,
            hint: withExample(query.fix.action, [query.fix.code], query.fix.rest),
            node: query.at,
            related: [{ node: list.load.call, message: `\`${list.name}\` is loaded here` }],
          });
          return;
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(loop.body);
}

const EXPLAIN = `# typeorm/query-in-loop

\`ordersByUser\` sends one query for the users, then one more for each user.

\`\`\`ts example-bad
import { Column, Entity, PrimaryGeneratedColumn, Repository } from "typeorm";

@Entity()
export class User {
  @PrimaryGeneratedColumn()
  id!: number;
}

@Entity()
export class Order {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "int" })
  userId!: number;
}

export async function ordersByUser(users: Repository<User>, orders: Repository<Order>) {
  const all = await users.find();
  const result = [];
  for (const user of all) {
    result.push({ user, orders: await orders.findBy({ userId: user.id }) });
  }
  return result;
}
\`\`\`

Load every user's orders in one query, then group them:

\`\`\`ts example-good
import { Column, Entity, In, PrimaryGeneratedColumn, Repository } from "typeorm";

@Entity()
export class User {
  @PrimaryGeneratedColumn()
  id!: number;
}

@Entity()
export class Order {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "int" })
  userId!: number;
}

export async function ordersByUser(users: Repository<User>, orders: Repository<Order>) {
  const all = await users.find();
  const loaded = await orders.findBy({ userId: In(all.map((user) => user.id)) });
  return all.map((user) => ({ user, orders: loaded.filter((order) => order.userId === user.id) }));
}
\`\`\`

There is no quick fix: grouping the rows by item is code the loop does not show.

## Why it matters

Each query is a round trip to the database, so the time grows with the number of items. Measured on TypeORM 0.3.17 with PostgreSQL 16: a loop of \`findBy({ userId: user.id })\` over 4 users sent 5 queries; \`findBy({ userId: In(ids) })\` sent 1.

It reads a list loaded in the function with \`find\`, \`findBy\` or a query builder's \`getMany()\`, and a loop over it: \`for … of\`, \`for\` with an index up to its \`length\`, \`forEach\`, \`map\` and \`flatMap\`, awaited or not: a repository method starts its query when it is called. In the loop, it reports a \`find…\`, \`count…\` or \`exist…\` on a repository or an entity manager whose \`where\` is an object literal with a property of the item (\`{ userId: user.id }\`), and a query builder's \`get…\` whose \`where\` compares a column with a parameter that is a property of the item (\`"order.userId = :userId", { userId: user.id }\`). The fix line writes the one query with your names: \`findBy\` with \`In(…)\` for a \`find…\` (a \`find\` keeps its other options), and a query builder with \`IN\` and \`groupBy\` for a \`count…\` or \`exist…\`.

Not reported: writes in a loop (each may need its own statement), loops over a list that no query in the function returned, and queries made through a function of the project.

The rule is an add-on: a loop over a few rows may cost less than the code that groups the result.

## What it does not catch

- a query whose condition uses the item through another variable (\`const id = user.id\`);
- a query in a function called from the loop;
- an awaited lazy relation (\`await user.orders\`) in a loop.

## Turn it on or off

\`\`\`ts
addons: ["typeorm/query-in-loop"]
\`\`\`
`;

export const queryInLoop = defineRule({
  kind: "file",
  meta: {
    description:
      "A read query in a loop over the result of another query, filtered by each item: one query per item (N+1 queries) where one query with `In(…)` or a join would do.",
    summary: "a read query in a loop over another query's rows (N+1 queries)",
    defaultSeverity: "warning",
    tier: "addon",
    addon: "query-in-loop",
    heuristic: true,
    group: "queries",
    explain: EXPLAIN,
  },
  check(ctx) {
    for (const list of loadedValues(ctx)) {
      if (list.list !== undefined || !list.load.many) continue;
      for (const loop of loopsOver(ctx, list)) checkLoop(ctx, list, loop);
    }
  },
});
