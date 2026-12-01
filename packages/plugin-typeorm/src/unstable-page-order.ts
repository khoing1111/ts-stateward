import { defineRule, offByDefaultText } from "@stateward/core";
import ts from "@stateward/core/typescript";
import type { FileContext, OffByDefault } from "@stateward/core";
import { builderName, flowsOf } from "./builders.js";
import type { Flow, Step } from "./builders.js";
import { orderIsUnique, propertyNamed, readEntity } from "./entities.js";
import type { Entity, EntityRead } from "./entities.js";
import {
  declaredAs,
  entityText,
  entityTypeOf,
  isConst,
  literalText,
  objectLiteralOf,
  oneLine,
  onManager,
  onRepositoryOrManager,
  propertyOf,
  typeormCall,
  unwrapped,
} from "./typeorm.js";
const FIND_PAGING = ["take", "skip"];
const BUILDER_PAGING = ["take", "skip", "limit", "offset"];
const ORDER_METHODS: ReadonlySet<string> = new Set(["orderBy", "addOrderBy"]);

/** `take`, `take` and `skip`, or `take`, `skip` and `limit`, with the verb that follows them. */
function pagingText(names: readonly string[]): string {
  const quoted = names.map((name) => `\`${name}\``);
  const list =
    quoted.length === 1
      ? (quoted[0] ?? "")
      : `${quoted.slice(0, -1).join(", ")} and ${quoted.at(-1) ?? ""}`;
  return `${list} without`;
}

function noOrderHeadline(names: readonly string[], order: string): string {
  const verb = names.length === 1 ? "returns" : "return";
  return `${pagingText(names)} \`${order}\` ${verb} rows in no fixed order, so pages can repeat or skip rows`;
}

function notUniqueHeadline(column: string): string {
  return `the page order ends with \`${column}\`, which is not unique, so rows with the same value can repeat across pages`;
}

const UNREAD_ENTITY_HINT = "declare the entity in the project with literal decorator options";

/**
 * The entity a repository or a query builder holds, read from its type argument's symbol; unread
 * when the argument is not a class of the project, undefined when the type is not TypeORM's.
 */
function entityOf(ctx: FileContext, node: ts.Node): EntityRead | undefined {
  const found = entityTypeOf(ctx.types, node);
  if (found === undefined) return undefined;
  if (found.kind === "other") return { kind: "unread", name: found.text };
  if (!ctx.types.isOwnFile(found.declaration.getSourceFile().fileName)) {
    return { kind: "unread", name: found.name };
  }
  return readEntity(ctx, found.declaration);
}

/** The primary key of an entity, when it is read; never guessed. */
function primaryOf(entity: EntityRead | undefined): string[] | undefined {
  return entity?.kind === "read" && entity.entity.primary.length > 0
    ? entity.entity.primary
    : undefined;
}

// `find` and `findAndCount` with `take` or `skip` in their options.

/** The entity a repository or manager call reads: `Repository<Account>`, `manager.find(Account, …)`. */
function findEntity(
  ctx: FileContext,
  call: ts.CallExpression,
  receiver: ts.Expression,
  onManager: boolean,
): EntityRead | undefined {
  if (!onManager) return entityOf(ctx, receiver);
  const target = call.arguments[0];
  if (target === undefined) return undefined;
  const declared = declaredAs(ctx.types, unwrapped(target));
  if (declared.kind === "own" && ts.isClassDeclaration(declared.node)) {
    return readEntity(ctx, declared.node);
  }
  return { kind: "unread", name: oneLine(target) };
}

function checkFind(ctx: FileContext, call: ts.CallExpression): void {
  const found = typeormCall(ctx, call);
  // A list load with find options: `find`, `findAndCount`, whose options can page.
  const fact = found?.fact;
  if (found === undefined || !onRepositoryOrManager(found) || fact?.effect !== "load") return;
  if (fact.returns === "entity" || fact.argument?.holds !== "options") return;
  const manager = onManager(found);
  const argument = call.arguments[manager ? 1 : 0];
  if (argument === undefined) return;
  const text = `${oneLine(found.receiver)}.${found.method}(…)`;
  const options = objectLiteralOf(ctx.types, argument);
  if (options === undefined) {
    const keys = ctx.types.propertyKeysOf(argument);
    const pages =
      typeof keys === "object" &&
      FIND_PAGING.some((key) => keys.required.includes(key) || keys.optional.includes(key));
    if (pages) {
      ctx.unknown({
        message: `not checked: whether \`${text}\` returns pages in a fixed order: its options are built outside the call`,
        hint: "write the options as an object literal in the call, or a `const` holding one",
        node: argument,
      });
    }
    return;
  }
  const paging = FIND_PAGING.flatMap((key) => {
    const property = propertyOf(options, key);
    return property === undefined ? [] : [{ key, property }];
  });
  const first = paging.reduce<(typeof paging)[number] | undefined>(
    (earliest, page) =>
      earliest === undefined || page.property.getStart() < earliest.property.getStart()
        ? page
        : earliest,
    undefined,
  );
  if (first === undefined) return;
  const order = propertyOf(options, "order");
  const entity = findEntity(ctx, call, found.receiver, manager);
  if (order === undefined) {
    if (options.properties.some((p) => !ts.isPropertyAssignment(p))) {
      ctx.unknown({
        message: `not checked: whether \`${text}\` returns pages in a fixed order: its options are spread`,
        hint: "write `order` in the options of the call",
        node: options,
      });
      return;
    }
    const primary = primaryOf(entity);
    const keys = primary?.map((key) => `${key}: "DESC"`);
    ctx.report({
      message: noOrderHeadline(
        paging.map((page) => page.key),
        "order",
      ),
      hint:
        keys === undefined
          ? "add `order`, ending with a unique column such as the primary key"
          : `add \`order\`, ending with a unique column: \`order: { ${keys.join(", ")} }\``,
      node: first.property.name,
    });
    return;
  }
  checkFindOrder(ctx, text, order, entity, fixedColumns(ctx, options));
}

/**
 * The properties `where` fixes to one value: written `name: value` or `{ name }` with a value whose
 * type is a primitive that cannot be `undefined` or `null`. An operator (`In`, `Not`, a range) is
 * an object, so it fixes nothing; nor does a list of `where` objects, which matches any of them.
 * `where` is followed through a `const` of the file and through each branch of a conditional
 * (`cond ? { a, b } : { a }`): a column counts when every branch fixes it.
 */
function fixedColumns(ctx: FileContext, options: ts.ObjectLiteralExpression): string[] {
  const where = whereOf(options);
  return where === undefined ? [] : fixedIn(ctx, where, 0);
}

/** How many `const` names and conditionals `where` is followed through. */
const WHERE_FOLLOW_LIMIT = 5;

/** The value of `where` in find options: `where: value`, or `{ where }` naming a `const`. */
function whereOf(options: ts.ObjectLiteralExpression): ts.Expression | undefined {
  for (const property of options.properties) {
    if (ts.isShorthandPropertyAssignment(property) && property.name.text === "where") {
      return property.name;
    }
  }
  return propertyOf(options, "where")?.initializer;
}

function fixedIn(ctx: FileContext, start: ts.Expression, depth: number): string[] {
  if (depth > WHERE_FOLLOW_LIMIT) return [];
  const node = unwrapped(start);
  if (ts.isConditionalExpression(node)) {
    const whenTrue = fixedIn(ctx, node.whenTrue, depth + 1);
    const whenFalse = fixedIn(ctx, node.whenFalse, depth + 1);
    return whenTrue.filter((name) => whenFalse.includes(name));
  }
  if (ts.isIdentifier(node)) {
    const declaration = constDeclarationOf(ctx, node);
    const initializer = declaration?.initializer;
    return initializer === undefined ? [] : fixedIn(ctx, initializer, depth + 1);
  }
  if (!ts.isObjectLiteralExpression(node)) return [];
  const equal = (value: ts.Expression): boolean =>
    ctx.types.isPrimitive(value) && !ctx.types.canBeUndefined(value) && !ctx.types.canBeNull(value);
  return node.properties.flatMap((property) => {
    if (ts.isShorthandPropertyAssignment(property)) {
      return equal(property.name) ? [property.name.text] : [];
    }
    if (!ts.isPropertyAssignment(property)) return [];
    const name = ts.isIdentifier(property.name) ? property.name.text : literalText(property.name);
    return name !== undefined && equal(property.initializer) ? [name] : [];
  });
}

/**
 * The `const` a name refers to, in the project. The name of a shorthand property (`{ where }`)
 * stands for the property to the type checker, so its `const` is found by name in the blocks
 * around it, up to a function with a parameter of that name.
 */
function constDeclarationOf(
  ctx: FileContext,
  name: ts.Identifier,
): ts.VariableDeclaration | undefined {
  if (!ts.isShorthandPropertyAssignment(name.parent)) {
    const found = declaredAs(ctx.types, name);
    return found.kind === "own" && ts.isVariableDeclaration(found.node) && isConst(found.node)
      ? found.node
      : undefined;
  }
  for (let scope: ts.Node = name.parent; ; scope = scope.parent) {
    if (ts.isFunctionLike(scope) && scope.parameters.some((p) => bindsName(p.name, name.text))) {
      return undefined;
    }
    if (ts.isBlock(scope) || ts.isSourceFile(scope)) {
      for (const statement of scope.statements) {
        if (!ts.isVariableStatement(statement)) continue;
        for (const declaration of statement.declarationList.declarations) {
          if (!bindsName(declaration.name, name.text)) continue;
          return ts.isIdentifier(declaration.name) && isConst(declaration)
            ? declaration
            : undefined;
        }
      }
    }
    if (ts.isSourceFile(scope)) return undefined;
  }
}

/** Whether a binding (a name or a destructuring pattern) declares `text`. */
function bindsName(binding: ts.BindingName, text: string): boolean {
  if (ts.isIdentifier(binding)) return binding.text === text;
  return binding.elements.some(
    (element) => !ts.isOmittedExpression(element) && bindsName(element.name, text),
  );
}

function checkFindOrder(
  ctx: FileContext,
  text: string,
  order: ts.PropertyAssignment,
  entity: EntityRead | undefined,
  fixed: readonly string[],
): void {
  const object = objectLiteralOf(ctx.types, order.initializer);
  if (object === undefined || object.properties.some((p) => !ts.isPropertyAssignment(p))) {
    ctx.unknown({
      message: `not checked: whether the page order of \`${text}\` is unique: \`order\` is built outside the call`,
      hint: "write `order` as an object literal in the call",
      node: order.initializer,
    });
    return;
  }
  const properties = object.properties.filter(ts.isPropertyAssignment);
  const last = properties.at(-1);
  if (last === undefined) return;
  const lastName = last.name.getText();
  const value = unwrapped(last.initializer);
  if (ts.isObjectLiteralExpression(value) && propertyOf(value, "direction") === undefined) {
    ctx.unknown({
      message: `not checked: whether the page order of \`${text}\` is unique: it ends with the relation \`${lastName}\``,
      hint: "end the order with a column of the entity, such as its primary key",
      node: last.name,
    });
    return;
  }
  if (entity === undefined || entity.kind === "unread") {
    ctx.unknown({
      message: `not checked: whether \`${lastName}\` is unique: the columns of ${entityText(entity?.name)} cannot be read`,
      hint: UNREAD_ENTITY_HINT,
      node: last.name,
    });
    return;
  }
  const columns = properties.map((property) => property.name.getText());
  if (orderIsUnique(entity.entity, columns, fixed)) return;
  const missing = entity.entity.primary.filter((key) => !columns.includes(key));
  const direction = oneLine(last.initializer);
  const written = [
    ...properties.map((property) => `${property.name.getText()}: ${oneLine(property.initializer)}`),
    ...missing.map((key) => `${key}: ${direction}`),
  ];
  ctx.report({
    message: notUniqueHeadline(lastName),
    hint:
      missing.length === 0
        ? "end the order with a unique column"
        : `add the primary key last: \`order: { ${written.join(", ")} }\``,
    node: last.name,
  });
}

// Query builders with `take`, `skip`, `limit` or `offset`.

/** A column an `orderBy` or `addOrderBy` names, as written, and the node that writes it. */
type OrderColumn = { text: string; node: ts.Node; direction: string };

type OrderRead =
  | { kind: "read"; columns: OrderColumn[]; step: Step | undefined }
  | { kind: "unread"; node: ts.Node };

function directionOf(step: Step, index: number): string {
  const argument = step.call.arguments[index];
  return argument === undefined ? '"ASC"' : oneLine(argument);
}

function readOrder(steps: readonly Step[]): OrderRead {
  let columns: OrderColumn[] = [];
  let last: Step | undefined;
  for (const step of steps) {
    if (step.builder !== "SelectQueryBuilder" || !ORDER_METHODS.has(step.method)) continue;
    last = step;
    const argument = step.call.arguments[0];
    if (step.method === "orderBy") columns = [];
    if (argument === undefined) continue;
    const bare = unwrapped(argument);
    const text = literalText(bare);
    if (text !== undefined) {
      columns.push({ text, node: argument, direction: directionOf(step, 1) });
      continue;
    }
    if (step.method === "orderBy" && ts.isObjectLiteralExpression(bare)) {
      for (const property of bare.properties) {
        const key = ts.isPropertyAssignment(property) ? literalText(property.name) : undefined;
        if (key === undefined || !ts.isPropertyAssignment(property)) {
          return { kind: "unread", node: property };
        }
        columns.push({ text: key, node: property.name, direction: oneLine(property.initializer) });
      }
      continue;
    }
    return { kind: "unread", node: argument };
  }
  return { kind: "read", columns, step: last };
}

/** The property an `orderBy` column names on the builder's entity, or undefined. */
function propertyOfColumn(
  entity: Entity,
  alias: string | undefined,
  column: string,
): string | undefined {
  const dot = column.lastIndexOf(".");
  const prefix = dot === -1 ? undefined : column.slice(0, dot);
  if (prefix !== undefined && alias !== undefined && prefix !== alias) return undefined;
  return propertyNamed(entity, column.slice(dot + 1));
}

function checkFlow(ctx: FileContext, flow: Flow): void {
  const steps = flow.segments.flatMap((segment) => segment.steps);
  const paging = steps.filter(
    (step) => step.builder === "SelectQueryBuilder" && BUILDER_PAGING.includes(step.method),
  );
  const first = paging[0];
  const start = flow.segments[0];
  if (first === undefined || start === undefined) return;
  const name = builderName(flow, start);
  const alias = flow.segments.find((segment) => segment.fresh)?.alias;
  const order = readOrder(steps);
  const entity = entityOf(ctx, first.call);
  if (order.kind === "unread") {
    ctx.unknown({
      message:
        "not checked: whether the page order is unique: the `orderBy` column is not a string literal",
      hint: `write the column as a string literal: \`.addOrderBy("${alias === undefined ? "" : `${alias}.`}${primaryOf(entity)?.[0] ?? "column"}", "DESC")\``,
      node: order.node,
    });
    return;
  }
  const last = order.columns.at(-1);
  if (last === undefined) {
    const escape = flow.escapes[0];
    if (escape !== undefined || !start.fresh) {
      ctx.unknown({
        message: `not checked: whether ${name} returns pages in a fixed order: ${
          escape === undefined
            ? "it is built in another function"
            : `it is passed to \`${escape.callee}\``
        }`,
        hint:
          escape === undefined
            ? "add `orderBy` in the function that adds the page, ending with a unique column"
            : "add `orderBy` before passing it, ending with a unique column",
        node: first.name,
      });
      return;
    }
    const prefix = alias === undefined ? "" : `${alias}.`;
    const methods = BUILDER_PAGING.filter((method) =>
      paging.some((step) => step.method === method),
    );
    const keys = primaryOf(entity)?.map(
      (key, index) => `.${index === 0 ? "orderBy" : "addOrderBy"}("${prefix}${key}", "DESC")`,
    );
    ctx.report({
      message: noOrderHeadline(methods, "orderBy"),
      hint:
        keys === undefined
          ? "add `orderBy`, ending with a unique column such as the primary key"
          : `add \`orderBy\`, ending with a unique column: \`${keys.join("")}\``,
      node: first.name,
    });
    return;
  }
  if (entity === undefined || entity.kind === "unread") {
    ctx.unknown({
      message: `not checked: whether \`${last.text}\` is unique: the columns of ${entityText(entity?.name)} cannot be read`,
      hint: UNREAD_ENTITY_HINT,
      node: last.node,
    });
    return;
  }
  const properties: string[] = [];
  for (const column of order.columns) {
    const property = propertyOfColumn(entity.entity, alias, column.text);
    if (property === undefined) {
      if (column !== last) continue;
      ctx.unknown({
        message: `not checked: whether \`${column.text}\` is unique: it is not a column of \`${entity.entity.name}\``,
        hint:
          alias === undefined
            ? `write the column as a property of \`${entity.entity.name}\``
            : `write the column as the alias and property: \`"${alias}.${column.text.slice(column.text.lastIndexOf(".") + 1)}"\``,
        node: column.node,
      });
      return;
    }
    properties.push(property);
  }
  if (orderIsUnique(entity.entity, properties)) return;
  const prefix = alias === undefined ? "" : `${alias}.`;
  const missing = entity.entity.primary.filter((key) => !properties.includes(key));
  const added = missing.map((key) => `.addOrderBy("${prefix}${key}", ${last.direction})`);
  ctx.report({
    message: notUniqueHeadline(last.text),
    hint:
      added.length === 0
        ? "end the order with a unique column"
        : `add the primary key last: \`${added.join("")}\``,
    node: last.node,
  });
}

/** Off by default since 1.3: 4 of 15 of its findings checked on real projects were right. */
const OFF_BY_DEFAULT: OffByDefault = { since: "1.3", right: 4, checked: 15 };

const EXPLAIN = `# typeorm/unstable-page-order

Two calls of \`invoicePage\` for pages 0 and 1 can return the same invoice, and miss another.

\`\`\`ts example-bad
import { Column, Entity, PrimaryGeneratedColumn, Repository } from "typeorm";

@Entity()
export class Invoice {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "timestamptz" })
  createdAt!: Date;
}

export function invoicePage(invoices: Repository<Invoice>, page: number) {
  return invoices.find({ take: 20, skip: page * 20 });
}
\`\`\`

Order the rows, ending with a unique column such as the primary key:

\`\`\`ts example-good
import { Column, Entity, PrimaryGeneratedColumn, Repository } from "typeorm";

@Entity()
export class Invoice {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "timestamptz" })
  createdAt!: Date;
}

export function invoicePage(invoices: Repository<Invoice>, page: number) {
  return invoices.find({ take: 20, skip: page * 20, order: { createdAt: "DESC", id: "DESC" } });
}
\`\`\`

There is no quick fix: choose the order the pages follow, and end it with a unique column such as the primary key.

## Why it matters

PostgreSQL's documentation says that without \`ORDER BY\` rows are returned in an unspecified order, and that \`LIMIT\` and \`OFFSET\` then return an unpredictable subset. The order can change between two queries as rows are updated or the plan changes, so page 2 can repeat rows of page 1 and leave others out. An order whose last column is not unique (\`createdAt\`) has the same problem among rows with the same value.

It reads \`find\` and \`findAndCount\` on a repository or an entity manager whose options have \`take\` or \`skip\`, and query builders with \`take\`, \`skip\`, \`limit\` or \`offset\`, in one chain or on a builder held in a variable in the same function. A column is unique when it is the primary key, has \`unique: true\`, or a unique \`@Index\` or \`@Unique\` covers it (with all of that index's columns in the order, or fixed by an equality in \`where\`). A \`where\` column counts as fixed when its value is a literal or a value whose type cannot be \`undefined\` or \`null\`; \`In(…)\`, \`Not(…)\` and range operators do not fix it. \`where\` is followed through a \`const\` of the file and through each branch of a conditional (\`cond ? { organizationId, name } : { organizationId }\`): a column counts when every branch fixes it. The entity's columns are read from its class and the classes it extends.

The pack is experimental: its findings have not yet been measured on enough real projects.

## When it says “not checked”

- the options or the \`order\` are built outside the call, or spread;
- the order ends with a relation, or with a column that is not a property of the entity (a joined table, an expression);
- the entity's class is not in the project (the repository's type argument is an interface), or an option of its column, index or constraint decorators is not a literal. The entity is read from the type argument's symbol (\`Repository<Account>\`, \`class AccountRepository extends Repository<Account>\`), and a primary key that is not read is never guessed: the fix then names no column;
- a builder with a page and no order was created in another function, or is passed to one.

## What it does not catch

- a database unique index that the entity's decorators do not declare;
- an order set on one path only (\`if (sort) qb.orderBy(…)\`): any order counts;
- \`getRawMany()\` and \`query()\` with \`LIMIT\` written in SQL.

## Turn it on or off

${offByDefaultText(OFF_BY_DEFAULT)}

\`\`\`ts
addons: ["typeorm/unstable-page-order"]
rules: { "typeorm/unstable-page-order": "error" } // on, as an error
\`\`\`
`;

export const unstablePageOrder = defineRule({
  kind: "file",
  meta: {
    description:
      "A TypeORM query that returns a page (`take`, `skip`, `limit` or `offset`) with no order, or with an order whose last column is not unique: the database returns rows in no fixed order, so pages can repeat or skip rows.",
    summary:
      "a paged TypeORM query with no order, or an order that does not end with a unique column",
    defaultSeverity: "warning",
    tier: "addon",
    addon: "unstable-page-order",
    offByDefault: OFF_BY_DEFAULT,
    group: "queries",
    explain: EXPLAIN,
  },
  check(ctx) {
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) checkFind(ctx, node);
      ts.forEachChild(node, visit);
    };
    visit(ctx.sourceFile);
    for (const flow of flowsOf(ctx)) checkFlow(ctx, flow);
  },
});
