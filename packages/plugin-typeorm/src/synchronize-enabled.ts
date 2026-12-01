import { existsSync } from "node:fs";
import path from "node:path";
import { defineRule } from "@stateward/core";
import ts from "@stateward/core/typescript";
import type { FileContext } from "@stateward/core";
import { DATA_SOURCE_CLASSES } from "./facts.js";
import { calleeName, isTypeorm, objectLiteralOf, propertyOf, unwrapped } from "./typeorm.js";

/** The folder of the nearest `tsconfig.json` or `package.json` above a file: its project. */
function projectRoot(file: string): string {
  for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, "tsconfig.json")) || existsSync(path.join(dir, "package.json"))) {
      return dir;
    }
    if (path.dirname(dir) === dir) return path.dirname(file);
  }
}

/**
 * Whether a file is a test: `*.spec.ts`, `*.test.ts`, or under a `test/`, `tests/` or `__tests__/` folder
 * of its project. Test data sources often synchronize a throwaway database on purpose.
 */
function isTestFile(file: string): boolean {
  const relative = path.relative(projectRoot(file), file).split(path.sep).join("/");
  return (
    /\.(?:spec|test)\.[cm]?tsx?$/.test(relative) || /(?:^|\/)(?:tests?|__tests__)\//.test(relative)
  );
}

/** The `@nestjs/typeorm` method a call is: `TypeOrmModule.forRoot(…)`, `forRootAsync(…)`. */
function nestMethod(ctx: FileContext, call: ts.CallExpression): string | undefined {
  const callee = call.expression;
  if (!ts.isPropertyAccessExpression(callee)) return undefined;
  const name = callee.name.text;
  if (name !== "forRoot" && name !== "forRootAsync") return undefined;
  const symbol = ctx.types.symbolAt(callee.name);
  const declaration = symbol === undefined ? undefined : ctx.types.declarationOf(symbol);
  return declaration !== undefined && ctx.types.packageOf(declaration.file) === "@nestjs/typeorm"
    ? name
    : undefined;
}

/** The objects a `useFactory` returns: an arrow's object body, or each `return { … }`. */
function factoryResults(ctx: FileContext, factory: ts.Expression): ts.Expression[] {
  const fn = unwrapped(factory);
  if (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn)) return [fn];
  if (!ts.isBlock(fn.body)) return [fn.body];
  const results: ts.Expression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node) && node.expression !== undefined) results.push(node.expression);
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(fn.body, visit);
  return results;
}

const DISABLE = "set `synchronize: false` and use migrations";

function report(ctx: FileContext, node: ts.Node): void {
  ctx.report({
    message:
      "`synchronize: true` changes the schema on every start, which can drop columns and their data",
    hint: DISABLE,
    node,
  });
}

function literalOf(node: ts.Expression): boolean | undefined {
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  return undefined;
}

/**
 * The literal `true` or `false` a name holds, by its type: `const synchronize = false` is typed
 * `false`; a `boolean` parameter is neither.
 */
function constValue(ctx: FileContext, name: ts.Identifier): boolean | undefined {
  const values = ctx.types.literalsOf(name);
  if (values === "not-finite" || values.length !== 1) return undefined;
  const [only] = values;
  return typeof only?.value === "boolean" ? only.value : undefined;
}

function checkOptions(ctx: FileContext, options: ts.Expression, where: string): void {
  const object = objectLiteralOf(ctx.types, options);
  if (object === undefined) {
    ctx.unknown({
      message: `not checked: whether ${where} sets \`synchronize: true\`: its options are not an object literal`,
      hint: "write the options as an object literal, or a `const` holding one",
      node: options,
    });
    return;
  }
  const property = propertyOf(object, "synchronize");
  const shorthand = object.properties.find(
    (p): p is ts.ShorthandPropertyAssignment =>
      ts.isShorthandPropertyAssignment(p) && p.name.text === "synchronize",
  );
  if (shorthand !== undefined) {
    const value = constValue(ctx, shorthand.name);
    if (value === true) report(ctx, shorthand);
    if (value === undefined) {
      ctx.unknown({
        message: `not checked: whether ${where} sets \`synchronize: true\`: \`synchronize\` is a variable`,
        hint: "write `synchronize: false`, and keep a test database's setting in its test files",
        node: shorthand,
      });
    }
    return;
  }
  if (property === undefined) {
    const spread = object.properties.find((p) => !ts.isPropertyAssignment(p));
    if (spread !== undefined) {
      ctx.unknown({
        message: `not checked: whether ${where} sets \`synchronize: true\`: its options are spread`,
        hint: "write `synchronize: false` in the options",
        node: spread,
      });
    }
    return;
  }
  const value = unwrapped(property.initializer);
  const literal = literalOf(value) ?? (ts.isIdentifier(value) ? constValue(ctx, value) : undefined);
  if (literal === false) return;
  if (literal === true) {
    report(ctx, property);
    return;
  }
  ctx.unknown({
    message: `not checked: whether ${where} sets \`synchronize: true\`: its value is not a literal`,
    hint: "write `synchronize: false`, and keep a test database's setting in its test files",
    node: property.initializer,
  });
}

function checkNest(ctx: FileContext, call: ts.CallExpression, method: string): void {
  const [argument] = call.arguments;
  if (argument === undefined) return;
  if (method === "forRoot") {
    checkOptions(ctx, argument, "`TypeOrmModule.forRoot(…)`");
    return;
  }
  const where = "`TypeOrmModule.forRootAsync(…)`";
  const object = objectLiteralOf(ctx.types, argument);
  const factory = object === undefined ? undefined : propertyOf(object, "useFactory");
  if (factory === undefined) {
    ctx.unknown({
      message: `not checked: whether ${where} sets \`synchronize: true\`: it has no \`useFactory\` written in the call`,
      hint: "return the options from a `useFactory` written in the call",
      node: argument,
    });
    return;
  }
  for (const result of factoryResults(ctx, factory.initializer)) checkOptions(ctx, result, where);
}

const EXPLAIN = `# typeorm/synchronize-enabled

Each start of the application below changes the \`shop\` database to match the entities.

\`\`\`ts example-bad
import { DataSource } from "typeorm";

export const dataSource = new DataSource({
  type: "postgres",
  database: "shop",
  synchronize: true,
});
\`\`\`

Turn it off and change the schema with migrations:

\`\`\`ts example-good
import { DataSource } from "typeorm";

export const dataSource = new DataSource({
  type: "postgres",
  database: "shop",
  synchronize: false,
  migrations: ["dist/migrations/*.js"],
});
\`\`\`

There is no quick fix: the migrations that replace it are written for your schema.

## Why it matters

TypeORM's documentation of the option says: "Be careful with this option and don't use this in production - otherwise you can lose production data." Measured on TypeORM 0.3.17 with PostgreSQL 16: a column added to the table outside the entity, holding data, was dropped on the next start with \`ALTER TABLE "r4_user" DROP COLUMN "legacy_note"\`. A renamed property is dropped and created again, empty.

It reads \`new DataSource({ … })\`, \`TypeOrmModule.forRoot({ … })\` and the objects the \`useFactory\` of \`TypeOrmModule.forRootAsync({ … })\` returns, written in the call or in a \`const\`. Files named \`*.spec.ts\` or \`*.test.ts\`, and files under a \`test/\` or \`__tests__/\` folder of the project, are not read: a test database is often synchronized on purpose.

The pack is experimental: its findings have not yet been measured on enough real projects.

## When it says “not checked”

- the options are not an object literal, or are spread without a \`synchronize\` of their own;
- \`synchronize\` is not a literal or a \`const\` holding one (\`synchronize: process.env.DB_SYNC === "true"\`, \`{ synchronize }\` from a parameter);
- \`forRootAsync\` has no \`useFactory\` written in the call (\`useClass\`, \`useExisting\`).

## What it does not catch

- \`dataSource.synchronize()\` called by the code, and \`migrationsRun\` with migrations that drop data;
- options read from \`ormconfig\` files or environment variables (\`TYPEORM_SYNCHRONIZE\`).

## Turn it on or off

\`\`\`ts
rules: { "typeorm/synchronize-enabled": "off" } // or "warning"
\`\`\`
`;

export const synchronizeEnabled = defineRule({
  kind: "file",
  meta: {
    description:
      "`synchronize: true` in the options of a TypeORM data source outside test files: TypeORM changes the schema to match the entities on every start, and drops columns they no longer declare, with their data.",
    summary: "a TypeORM data source with `synchronize: true`, which can drop columns on start",
    defaultSeverity: "error",
    tier: "core",
    group: "data-source",
    explain: EXPLAIN,
  },
  check(ctx) {
    if (isTestFile(ctx.file)) return;
    const visit = (node: ts.Node): void => {
      if (
        ts.isNewExpression(node) &&
        isTypeorm(ctx.types, calleeName(node.expression), DATA_SOURCE_CLASSES)
      ) {
        const [argument] = node.arguments ?? [];
        if (argument !== undefined) checkOptions(ctx, argument, "the data source");
      } else if (ts.isCallExpression(node)) {
        const method = nestMethod(ctx, node);
        if (method !== undefined) checkNest(ctx, node, method);
      }
      ts.forEachChild(node, visit);
    };
    visit(ctx.sourceFile);
  },
});
