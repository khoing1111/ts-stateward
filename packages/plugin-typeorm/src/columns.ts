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

/** The decorators that declare a column, as TypeORM exports them. */
export type ColumnDecorator =
  | "Column"
  | "PrimaryColumn"
  | "PrimaryGeneratedColumn"
  | "CreateDateColumn"
  | "UpdateDateColumn"
  | "DeleteDateColumn";

const DECORATORS: ReadonlySet<string> = new Set<ColumnDecorator>([
  "Column",
  "PrimaryColumn",
  "PrimaryGeneratedColumn",
  "CreateDateColumn",
  "UpdateDateColumn",
  "DeleteDateColumn",
]);

function isColumnDecorator(name: string): name is ColumnDecorator {
  return DECORATORS.has(name);
}

/** The options a column decorator is given, read; or the argument that could not be read. */
export type OptionsRead =
  | { kind: "read"; options: ts.ObjectLiteralExpression | undefined }
  | { kind: "unread"; at: ts.Node };

/** A property with a column decorator, and what the decorator says as written. */
export type ColumnRead = {
  property: ts.PropertyDeclaration;
  decorator: ColumnDecorator;
  call: ts.CallExpression;
  /** The type given as the first argument (`@Column("numeric")`), when it is one. */
  typeArgument: ts.Expression | undefined;
  options: OptionsRead;
};

function readOptions(ctx: FileContext, argument: ts.Expression | undefined): OptionsRead {
  if (argument === undefined) return { kind: "read", options: undefined };
  const options = objectLiteralOf(ctx.types, argument);
  return options === undefined ? { kind: "unread", at: argument } : { kind: "read", options };
}

/** Whether an argument is a string literal (a column type or a generation strategy). */
function isText(node: ts.Expression): boolean {
  return literalText(unwrapped(node)) !== undefined;
}

/**
 * Where a decorator's options are: `@Column(options)` or `@Column("numeric", options)`;
 * `@PrimaryGeneratedColumn("uuid", options)`.
 */
function columnRead(
  ctx: FileContext,
  property: ts.PropertyDeclaration,
  decorator: ColumnDecorator,
  call: ts.CallExpression,
): ColumnRead {
  const [first, second] = call.arguments;
  const base = { property, decorator, call };
  if (first !== undefined && isText(first)) {
    const typeArgument = decorator === "PrimaryGeneratedColumn" ? undefined : unwrapped(first);
    return { ...base, typeArgument, options: readOptions(ctx, second) };
  }
  return { ...base, typeArgument: undefined, options: readOptions(ctx, first) };
}

function isFunctionArgument(node: ts.Expression): boolean {
  const bare = unwrapped(node);
  return ts.isArrowFunction(bare) || ts.isFunctionExpression(bare);
}

/** The properties of the file's classes with a TypeORM column decorator, in source order. */
export function columnsOf(ctx: FileContext): ColumnRead[] {
  const found: ColumnRead[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyDeclaration(node)) {
      for (const decorator of ts.getDecorators(node) ?? []) {
        const call = decorator.expression;
        if (!ts.isCallExpression(call)) continue;
        const declared = declaredAs(ctx.types, calleeName(call.expression));
        if (declared.kind !== "typeorm" || declared.owner !== undefined) continue;
        if (!isColumnDecorator(declared.name)) continue;
        // `@Column(() => Name)` embeds an entity's columns (TypeORM's `Column` registers a
        // function argument as an embedded): the property is not a column of its own.
        const [first] = call.arguments;
        if (first !== undefined && isFunctionArgument(first)) continue;
        found.push(columnRead(ctx, node, declared.name, call));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ctx.sourceFile);
  return found;
}

/** An option of a column's options object, as written: the value node, or undefined when absent. */
export function optionValue(
  options: ts.ObjectLiteralExpression | undefined,
  name: string,
): ts.Expression | undefined {
  if (options === undefined) return undefined;
  const property = propertyOf(options, name);
  return property === undefined ? undefined : unwrapped(property.initializer);
}

/** How the decorator is written in a message: `@Column`. */
export function decoratorText(column: ColumnRead): string {
  return `@${column.decorator}`;
}

/** The property's name as the code writes it. */
export function propertyName(column: ColumnRead): string {
  return column.property.name.getText();
}
