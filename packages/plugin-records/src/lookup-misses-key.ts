import ts from "@stateward/core/typescript";
import { defineRule, matchesName, option, type FileContext } from "@stateward/core";
import { checkedThroughConst } from "./uses.js";
import { declaredKeyType, type DeclaredKeyType } from "./key-type.js";
import { isWriteTarget, ownKeyTest, skipParentheses, stripParentheses } from "./syntax.js";
import {
  INSERTED_MAX,
  compactText,
  fitted,
  listItems,
  oneLineText,
  shorten,
} from "./lookup-text.js";

const EXPLAIN = `# records/lookup-misses-key

A lookup like \`labels[status]\` is typed as always present; a value with no entry gives \`undefined\`, and the page shows "undefined" or the next call throws.

\`\`\`ts example-bad
type Status = "idle" | "failed";

const labels: Record<string, string> = { idle: "Idle" };

export function title(status: Status): string {
  return labels[status].toUpperCase();
}
\`\`\`

Give the table an entry for every value. When the key's type is declared apart from the table, say so with \`as const satisfies\`, so a missing entry fails to compile where the table is written:

\`\`\`ts example-good
type Status = "idle" | "failed";

const labels = { idle: "Idle", failed: "Failed" } as const satisfies Record<Status, string>;

export function title(status: Status): string {
  return labels[status].toUpperCase();
}
\`\`\`

The message names the missing entries (the first 3, then a count). The fix line follows what the code shows:

| The code | The fix line suggests |
| --- | --- |
| the key is typed with a union or enum declared apart from the table (\`status: Status\`) | \`as const satisfies Record<Status, …>\`, with a note where \`Status\` is declared |
| the key's type is not declared apart (an inline union, an inferred type) | the missing entries, or real keys for the table |
| one known key (\`HttpCode.Ok\`) on a table with no fixed keys | real keys for the table, or \`?.\` or \`??\` for a missing entry |
| the table comes from a cast (\`(value as Record<string, T>)[key]\`) | a type where the value is made, or \`??\` |

There is no quick fix: the values are the code's own. A read with a fallback (\`labels[status] ?? "Unknown"\`) is not reported; for a table partial on purpose, annotate it with \`Partial<Record<Status, V>>\` (an annotation, so that \`labels[status] ?? …\` type-checks; \`as const satisfies Partial<…>\` keeps the literal type, and reading it with a \`Status\` key then fails to compile):

\`\`\`ts example-good file=partial.ts
type Status = "idle" | "failed";

const labels: Partial<Record<Status, string>> = { idle: "Idle" };

export function title(status: Status): string {
  return labels[status] ?? "Unknown";
}
\`\`\`

## Why it matters

\`labels[status]\` is typed \`string\`, so the code uses it as text. When \`status\` is \`"failed"\` and \`labels\` has no \`failed\` entry, the read gives \`undefined\`: the page shows "undefined", or the next \`.toUpperCase()\` throws. The type promised a value the object does not have.

## What it does not catch

- A read whose type already includes \`undefined\` (an optional property, \`Partial<…>\`, \`noUncheckedIndexedAccess\`): TypeScript already makes you handle it.
- A read checked first with \`key in table\`, \`Object.hasOwn(table, key)\`, \`hasOwnProperty\`, or by testing the read itself (\`table[key]\`, \`typeof table[key] === "object"\`, \`table[key] !== undefined\`), in an \`if\`, before \`&&\`, or in a \`?:\` condition.
- A read of a table whose entries are typed to admit a missing value (\`Record<string, unknown>\`, \`any\`, or values with \`| undefined\`): TypeScript makes the code check the value before it is used. A read after an early \`return\` on a table typed \`Record<string, number>\` is still reported: stateward does not follow what runs between the test and the read.
- A read compared with a literal (\`table[key] === true\`): a missing entry is not equal.
- A read stored in a \`const\` whose first use checks for a missing entry (\`toggle?.kbd\`, \`if (!asset)\`, \`Array.isArray(shades)\`), also as the fallback of \`??\` or \`||\`, and a read after \`&&\` whose result has a fallback (\`(op && table[op]) ?? []\`).
- A key typed \`string\` or \`number\`, with no fixed set of values, and a table whose keys come from a generic (\`Record<K, string>\`).
- An enum's reverse lookup (\`Color[value]\`), arrays, tuples and array-likes (\`match[1]\`, \`files[0]\`): they are read by position.
- Writes (\`labels[status] = …\`).

## Turn it on or off

A table that is missing entries on purpose says so in its type: \`Partial<Record<Status, V>>\`, read as \`labels[status] ?? fallback\`. Turn the rule off only where a missing key is normal and handled in a way the rule cannot see:

\`\`\`ts
rules: { "records/lookup-misses-key": "off" } // or "warning"
rules: { "records/lookup-misses-key": ["error", { ignore: ["*_LABELS"] }] } // tables checked elsewhere
\`\`\`
`;

function isNothing(expression: ts.Expression): boolean {
  return (
    expression.kind === ts.SyntaxKind.NullKeyword ||
    ts.isVoidExpression(expression) ||
    (ts.isIdentifier(expression) && expression.text === "undefined")
  );
}

const EQUALITY: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
]);

const FALLBACKS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.QuestionQuestionToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.AmpersandAmpersandToken,
]);

/**
 * The code around the access already deals with a missing value (`?.`, `??`, `!`, a truthiness or
 * `undefined` test). The rule is about code that does not; when this is in doubt it says nothing.
 */
function dealsWithMissing(access: ts.Node): boolean {
  const current = skipParentheses(access);
  const parent = current.parent;
  if (ts.isNonNullExpression(parent) || ts.isTypeOfExpression(parent)) return true;
  if (
    (ts.isPropertyAccessExpression(parent) ||
      ts.isElementAccessExpression(parent) ||
      ts.isCallExpression(parent)) &&
    parent.expression === current &&
    parent.questionDotToken !== undefined
  ) {
    return true;
  }
  if (ts.isPrefixUnaryExpression(parent)) return parent.operator === ts.SyntaxKind.ExclamationToken;
  if (ts.isIfStatement(parent) || ts.isWhileStatement(parent)) return parent.expression === current;
  if (ts.isConditionalExpression(parent)) return parent.condition === current;
  if (!ts.isBinaryExpression(parent)) return false;
  const { kind } = parent.operatorToken;
  if (FALLBACKS.has(kind)) return parent.left === current;
  if (!EQUALITY.has(kind)) return false;
  const other = stripParentheses(parent.left === current ? parent.right : parent.left);
  return isNothing(other) || isLiteral(other);
}

/** `true`, `"on"`, `0`, `` `x` ``: a read compared with one is simply not equal when missing. */
function isLiteral(expression: ts.Expression): boolean {
  return (
    expression.kind === ts.SyntaxKind.TrueKeyword ||
    expression.kind === ts.SyntaxKind.FalseKeyword ||
    ts.isStringLiteral(expression) ||
    ts.isNumericLiteral(expression) ||
    ts.isNoSubstitutionTemplateLiteral(expression) ||
    (ts.isPrefixUnaryExpression(expression) &&
      expression.operator === ts.SyntaxKind.MinusToken &&
      ts.isNumericLiteral(expression.operand))
  );
}

function missingHeadline(map: string, missing: readonly string[], access: string): string {
  const keys = listItems(missing, " and ");
  return fitted(
    (cut) => `\`${cut(access)}\` can be undefined: \`${cut(map)}\` has no entry for ${keys}`,
  );
}

/**
 * Entries to add; with a separately declared key type (`Status`), also the declaration that makes
 * a missing one fail to compile. Without one, `satisfies` would only restate the keys written.
 */
function missingHint(map: string, declared: DeclaredKeyType | undefined): string {
  if (declared === undefined) return fitted((cut) => `add the missing keys to \`${cut(map)}\``);
  return fitted(
    (cut) =>
      `add the missing keys, and declare \`${cut(map)}\` with \`as const satisfies Record<${cut(declared.name)}, …>\` so a missing key fails to compile`,
  );
}

/** The note at a declared key type: what the table is read with, where that type is declared. */
function keyTypeNote(map: string, declared: DeclaredKeyType): { node: ts.Node; message: string } {
  return {
    node: declared.node,
    message: fitted(
      (cut) => `\`${cut(map)}\` is read with \`${cut(declared.name)}\` keys, declared here`,
    ),
  };
}

/** A key that is one known value (`HttpCode.Ok`): there is nothing to type, only an entry to add. */
function constantKeyHint(map: string): string {
  return fitted((cut) => `add the missing key to \`${cut(map)}\``);
}

/**
 * A constant key on a record with no fixed keys (a registry from a hook, a server response): there
 * is no literal to add an entry to, so the keys need a type, or the read a fallback.
 */
function registryHint(map: string, key: string): string {
  return fitted(
    (cut) =>
      `give \`${cut(map)}\` its real keys (\`Record<${shorten(key, INSERTED_MAX)} | …, …>\`), or handle a missing entry with \`?.\` or \`??\``,
  );
}

/** `(value as Record<string, T>)[key]`: the cast decides that any key is there. */
function castHeadline(value: string, type: string, access: string): string {
  return fitted(
    (cut) =>
      `\`${cut(access)}\` can be missing, but the cast to \`${shorten(type, INSERTED_MAX)}\` says it never is`,
  );
}

function castHint(value: string): string {
  return fitted(
    (cut) =>
      `type \`${cut(value)}\` where it is made, or handle a missing entry with \`??\`: the cast drops which keys it has`,
  );
}

/** The value under `as T` (or `<T>value`), parentheses removed; undefined when there is no cast. */
function castValue(expression: ts.Expression): ts.Expression | undefined {
  const node = stripParentheses(expression);
  return ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)
    ? stripParentheses(node.expression)
    : undefined;
}

/** The table's type (`Record<string, V>`) is in the fix line and the note, not the headline. */
function indexedHeadline(access: string): string {
  return fitted((cut) => `\`${cut(access)}\` can be missing, but its type says it never is`);
}

/** Where the table is declared: a variable or property (`as const satisfies` fits), or elsewhere. */
type TableKind = "variable" | "parameter" | "other";

/** The value type shown in a fix: the read's own type, or `…` when it is too long to quote. */
function valueShown(value: string): string {
  return value.length > INSERTED_MAX ? "…" : value;
}

/**
 * The ways to make a missing key visible (M22), in what the code can say: the table is checked
 * against the keys' type (`as const satisfies` on a variable, the type itself on a parameter), or
 * it is partial on purpose and each read has a fallback (`Partial<Record<…>>` and `??`).
 */
function indexedHint(
  map: string,
  key: string,
  declared: DeclaredKeyType | undefined,
  kind: TableKind,
  value: string,
): string {
  const keys = declared?.name ?? "…";
  const shownValue = valueShown(value);
  const partialKeys = declared?.name ?? "string";
  const fixed = fitted((cut) => {
    if (kind === "variable") {
      return declared === undefined
        ? `- name the keys \`${cut(map)}\` has in a union type, and declare it \`as const satisfies Record<…, ${shownValue}>\`, so a missing entry fails to compile`
        : `- declare \`${cut(map)}\` with \`as const satisfies Record<${cut(keys)}, ${shownValue}>\`, so a missing entry fails to compile`;
    }
    return declared === undefined
      ? `- name the keys \`${cut(map)}\` has in a union type, and type it \`Record<…, ${shownValue}>\`, so a caller must give every entry`
      : `- type \`${cut(map)}\` as \`Record<${cut(keys)}, ${shownValue}>\`, so a caller must give every entry`;
  });
  const partial = fitted(
    (cut) =>
      `- or, if some entries are missing on purpose, type it \`Partial<Record<${cut(partialKeys)}, ${shownValue}>>\` and read it with \`${cut(map)}[${cut(key)}] ?? …\``,
  );
  return ["one of", fixed, partial].join("\n");
}

/** Whether the table is a variable or property, a parameter, or something else (a call, a field of a value). */
function tableKind(table: ts.Expression, ctx: FileContext): TableKind {
  const symbol = ctx.types.symbolAt(stripParentheses(table));
  const node = symbol === undefined ? undefined : ctx.types.declarationOf(symbol)?.node;
  if (node === undefined) return "other";
  if (ts.isParameter(node)) return "parameter";
  return ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node) ? "variable" : "other";
}

/**
 * The name the table is declared with (`labels` in `const labels: Record<string, string> = …`),
 * where `records/ambiguous-table` reports a table typed too loosely.
 */
function tableDeclaration(table: ts.Expression, ctx: FileContext): ts.Node | undefined {
  const symbol = ctx.types.symbolAt(stripParentheses(table));
  const declaration = symbol === undefined ? undefined : ctx.types.declarationOf(symbol);
  const node = declaration?.node;
  if (node === undefined) return undefined;
  return ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node) ? node.name : undefined;
}

/** `Color[value]`: an enum object maps names to values and, for numbers, values back to names. */
function isEnumObject(object: ts.Expression, ctx: FileContext): boolean {
  const symbol = ctx.types.symbolAt(stripParentheses(object));
  const declaration = symbol === undefined ? undefined : ctx.types.declarationOf(symbol);
  return declaration !== undefined && ts.isEnumDeclaration(declaration.node);
}

/**
 * Whether `condition`, when true, means the read `access` gave a value: the read itself
 * (`if (t[k])`), `typeof t[k] === "object"` (any name but `"undefined"`), or `t[k] !== undefined`
 * (also `!= null`).
 */
function testsRead(condition: ts.Expression, access: string, ctx: FileContext): boolean {
  // `current?.[field]` tests the same read as `current[field]`.
  const text = (node: ts.Expression): string =>
    compactText(stripParentheses(node), ctx.sourceFile)
      .replace(/\?\.(?=\[)/g, "")
      .replace(/\?\./g, ".");
  if (text(condition) === access) return true;
  // `Array.isArray(t[k])`: an array is a value.
  if (
    ts.isCallExpression(condition) &&
    condition.arguments.length === 1 &&
    compactText(condition.expression, ctx.sourceFile) === "Array.isArray" &&
    condition.arguments[0] !== undefined &&
    text(condition.arguments[0]) === access
  ) {
    return true;
  }
  // `t[k] instanceof Date`.
  if (
    ts.isBinaryExpression(condition) &&
    condition.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword &&
    text(condition.left) === access
  ) {
    return true;
  }
  if (!ts.isBinaryExpression(condition)) return false;
  const { kind } = condition.operatorToken;
  const other =
    text(condition.left) === access
      ? stripParentheses(condition.right)
      : text(condition.right) === access
        ? stripParentheses(condition.left)
        : undefined;
  if (other !== undefined) {
    const differs =
      kind === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
      kind === ts.SyntaxKind.ExclamationEqualsToken;
    return differs && isNothing(other);
  }
  const equals =
    kind === ts.SyntaxKind.EqualsEqualsEqualsToken || kind === ts.SyntaxKind.EqualsEqualsToken;
  if (!equals) return false;
  const left = stripParentheses(condition.left);
  const right = stripParentheses(condition.right);
  const [test, name] = ts.isTypeOfExpression(left) ? [left, right] : [right, left];
  return (
    ts.isTypeOfExpression(test) &&
    text(test.expression) === access &&
    ts.isStringLiteral(name) &&
    name.text !== "undefined"
  );
}

/** Whether `condition` is a test that `key` is present in `object`, or that its read gave a value. */
function testsKey(
  condition: ts.Expression,
  object: string,
  key: string,
  access: string,
  ctx: FileContext,
): boolean {
  const text = (node: ts.Node): string => compactText(node, ctx.sourceFile);
  const inner = stripParentheses(condition);
  if (testsRead(inner, access, ctx)) return true;
  if (ts.isBinaryExpression(inner) && inner.operatorToken.kind === ts.SyntaxKind.InKeyword) {
    return text(inner.left) === key && text(inner.right) === object;
  }
  if (!ts.isCallExpression(inner)) return false;
  const test = ownKeyTest(inner);
  return test !== undefined && text(test[0]) === object && text(test[1]) === key;
}

/**
 * Whether `condition` being `truth` means the key is present: the test itself when true, its
 * negation when false, either side of `&&` when true, either side of `||` when false.
 */
function establishes(
  condition: ts.Expression,
  truth: boolean,
  object: string,
  key: string,
  access: string,
  ctx: FileContext,
): boolean {
  const inner = stripParentheses(condition);
  if (ts.isPrefixUnaryExpression(inner) && inner.operator === ts.SyntaxKind.ExclamationToken) {
    return establishes(inner.operand, !truth, object, key, access, ctx);
  }
  if (ts.isBinaryExpression(inner)) {
    const { kind } = inner.operatorToken;
    const joins = truth ? ts.SyntaxKind.AmpersandAmpersandToken : ts.SyntaxKind.BarBarToken;
    if (kind === joins) {
      return (
        establishes(inner.left, truth, object, key, access, ctx) ||
        establishes(inner.right, truth, object, key, access, ctx)
      );
    }
  }
  if (!truth) return testsMissing(inner, access, ctx);
  return testsKey(inner, object, key, access, ctx);
}

/**
 * Whether `condition`, when false, means the read `access` gave a value: `typeof t[k] !== "number"`
 * (any name but `"undefined"`), `typeof t[k] === "undefined"`, `t[k] === undefined` (also
 * `== null`). `t[k] === null` and `t[k] !== false` do not: the key can still be missing.
 */
function testsMissing(condition: ts.Expression, access: string, ctx: FileContext): boolean {
  if (!ts.isBinaryExpression(condition)) return false;
  // `table?.[s]` tests the same read as `table[s]`.
  const text = (node: ts.Expression): string =>
    compactText(stripParentheses(node), ctx.sourceFile)
      .replace(/\?\.(?=\[)/g, "")
      .replace(/\?\./g, ".");
  const { kind } = condition.operatorToken;
  const differs =
    kind === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
    kind === ts.SyntaxKind.ExclamationEqualsToken;
  const equals =
    kind === ts.SyntaxKind.EqualsEqualsEqualsToken || kind === ts.SyntaxKind.EqualsEqualsToken;
  if (!differs && !equals) return false;
  const left = stripParentheses(condition.left);
  const right = stripParentheses(condition.right);
  const [test, name] = ts.isTypeOfExpression(left) ? [left, right] : [right, left];
  if (ts.isTypeOfExpression(test) && text(test.expression) === access && ts.isStringLiteral(name)) {
    return differs ? name.text !== "undefined" : name.text === "undefined";
  }
  if (!equals) return false;
  const other = text(left) === access ? right : text(right) === access ? left : undefined;
  if (other === undefined) return false;
  // `=== undefined` misses only a missing value; `== null` and `== undefined` also take `null`.
  const loose = kind === ts.SyntaxKind.EqualsEqualsToken;
  return ts.isIdentifier(other) && other.text === "undefined"
    ? true
    : loose && other.kind === ts.SyntaxKind.NullKeyword;
}

/**
 * The read sits where `key in map`, `Object.hasOwn(map, key)` or `map.hasOwnProperty(key)` (same
 * key and map text) has decided the key is there: in the `then` of an `if`, the right of `&&`, or
 * the `?:` branch the test selects.
 */
function isGuardedByKeyTest(access: ts.ElementAccessExpression, ctx: FileContext): boolean {
  const object = compactText(access.expression, ctx.sourceFile);
  const key = compactText(access.argumentExpression, ctx.sourceFile);
  const read = compactText(access, ctx.sourceFile);
  let child: ts.Node = access;
  for (let node = access.parent; !ts.isSourceFile(node); node = node.parent) {
    if (
      ts.isIfStatement(node) &&
      child !== node.expression &&
      establishes(node.expression, child === node.thenStatement, object, key, read, ctx)
    ) {
      return true;
    }
    if (
      ts.isConditionalExpression(node) &&
      child !== node.condition &&
      establishes(node.condition, child === node.whenTrue, object, key, read, ctx)
    ) {
      return true;
    }
    if (
      ts.isBinaryExpression(node) &&
      node.right === child &&
      node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
      establishes(node.left, true, object, key, read, ctx)
    ) {
      return true;
    }
    child = node;
  }
  return false;
}

/** The name a lookup table is read by: `labels` for `labels[k]` and `this.labels[k]`. */
function tableName(table: ts.Expression): string | undefined {
  if (ts.isIdentifier(table)) return table.text;
  return ts.isPropertyAccessExpression(table) ? table.name.text : undefined;
}

/**
 * The value is stored in a `const` whose first use checks for a missing entry
 * (`const toggle = actions[id]; toggle?.kbd`), also as the fallback of `??` or `||`
 * (`const asset = icons[name] ?? icons[fallback]; if (!asset) …`).
 */
function storedAndChecked(access: ts.ElementAccessExpression, ctx: FileContext): boolean {
  let current: ts.Node = skipParentheses(access);
  for (;;) {
    const parent = current.parent;
    if (
      ts.isBinaryExpression(parent) &&
      parent.right === current &&
      (parent.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
        parent.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
        // `(op && labels[op]) ?? fallback`: the read is the value of the `&&` when it is reached.
        parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
    ) {
      current = skipParentheses(parent);
    } else break;
  }
  return (
    (current !== access && dealsWithMissing(current)) || checkedThroughConst(current, ctx.types)
  );
}

const FILLS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.QuestionQuestionEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
]);

/** `t[k] ??= v`, `t[k] ||= v`, `t[k] = t[k] ?? v`, `t[k] = t[k] || v`: the entry of `read` is made when missing. */
function fillsEntry(statement: ts.Statement, read: string, sourceFile: ts.SourceFile): boolean {
  if (!ts.isExpressionStatement(statement)) return false;
  const expression = stripParentheses(statement.expression);
  if (!ts.isBinaryExpression(expression)) return false;
  if (compactText(expression.left, sourceFile) !== read) return false;
  const { kind } = expression.operatorToken;
  if (FILLS.has(kind)) return true;
  if (kind !== ts.SyntaxKind.EqualsToken) return false;
  const value = stripParentheses(expression.right);
  return (
    ts.isBinaryExpression(value) &&
    (value.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
      value.operatorToken.kind === ts.SyntaxKind.BarBarToken) &&
    compactText(value.left, sourceFile) === read
  );
}

/**
 * An earlier statement of the same function makes the entry when it is missing
 * (`m[k] = m[k] ?? {}; m[k][a] = true`, umami in user trial 1.0.2), in this block or one around it.
 */
function filledBefore(access: ts.ElementAccessExpression, sourceFile: ts.SourceFile): boolean {
  const read = compactText(access, sourceFile);
  for (let node: ts.Node = access; !ts.isSourceFile(node); node = node.parent) {
    if (ts.isFunctionLike(node)) return false;
    const parent = node.parent;
    if (!ts.isBlock(parent) && !ts.isSourceFile(parent)) continue;
    const statements: readonly ts.Statement[] = parent.statements;
    const at = statements.findIndex((statement) => statement === node);
    if (statements.slice(0, at).some((statement) => fillsEntry(statement, read, sourceFile))) {
      return true;
    }
  }
  return false;
}

/**
 * Whether the table is built in the function that reads it: a local variable of that function,
 * written by index (`steps[step.id] = step`, in a loop or not) before the read.
 */
function filledInFunction(access: ts.ElementAccessExpression, ctx: FileContext): boolean {
  const table = skipParentheses(access.expression);
  if (!ts.isIdentifier(table)) return false;
  const symbol = ctx.types.symbolAt(table);
  if (symbol === undefined) return false;
  let body: ts.Node | undefined;
  for (let node: ts.Node = access.parent; !ts.isSourceFile(node); node = node.parent) {
    if (ts.isFunctionLike(node)) {
      body = node;
      break;
    }
  }
  if (body === undefined) return false;
  const sameTable = (node: ts.Node): boolean =>
    ts.isIdentifier(node) && node.text === table.text && ctx.types.symbolAt(node)?.id === symbol.id;
  const seen = { declared: false, written: false };
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && sameTable(node.name)) seen.declared = true;
    if (
      ts.isElementAccessExpression(node) &&
      node.getEnd() <= access.getStart() &&
      sameTable(skipParentheses(node.expression)) &&
      isWriteTarget(node)
    ) {
      seen.written = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
  return seen.declared && seen.written;
}

/** The hint for a table the same function fills and reads back. */
function filledHint(
  map: string,
  access: ts.ElementAccessExpression,
  sourceFile: ts.SourceFile,
): string {
  const key = oneLineText(access.argumentExpression, sourceFile);
  return fitted(
    (cut) =>
      `\`${cut(map)}\` is filled in this function and \`${cut(map)}[${shorten(key, INSERTED_MAX)}]\` is read back: build that entry in the same pass, or keep the value you wrote`,
  );
}

function checkAccess(
  node: ts.ElementAccessExpression,
  ignore: readonly string[],
  ctx: FileContext,
): void {
  if (isWriteTarget(node) || dealsWithMissing(node) || storedAndChecked(node, ctx)) return;
  const name = tableName(node.expression);
  if (name !== undefined && matchesName(name, ignore)) return;
  const keys = ctx.types.literalsOf(node.argumentExpression);
  if (keys === "not-finite") return;
  if (keys.some((key) => typeof key.value !== "string" && typeof key.value !== "number")) return;
  const present = ctx.types.propertyKeysOf(node.expression);
  if (present === "not-object" || present === "generic") return;
  const known = new Set([...present.required, ...present.optional]);
  const missing = keys.filter((key) => !known.has(String(key.value)));
  if (missing.length === 0 || ctx.types.canBeUndefined(node)) return;
  if (isEnumObject(node.expression, ctx) || isGuardedByKeyTest(node, ctx)) return;
  // `Record<string, unknown>`: the entry's own type admits a missing value, so TypeScript makes the
  // code check it before any use.
  if (ctx.types.declaredEntryCanBeMissing(node)) return;
  if (filledBefore(node, ctx.sourceFile)) return;
  const map = oneLineText(node.expression, ctx.sourceFile);
  const access = oneLineText(node, ctx.sourceFile);
  if (present.indexSignature) {
    const key = oneLineText(node.argumentExpression, ctx.sourceFile);
    const type = ctx.types.typeTextOf(node.expression);
    const cast = castValue(node.expression);
    if (cast !== undefined) {
      const value = oneLineText(cast, ctx.sourceFile);
      ctx.report({ node, message: castHeadline(value, type, access), hint: castHint(value) });
      return;
    }
    const [only] = keys;
    const table = tableDeclaration(node.expression, ctx);
    const declared = keys.length === 1 ? undefined : declaredKeyType(node.argumentExpression, ctx);
    ctx.report({
      node,
      ...(table === undefined ? {} : { about: table }),
      message: indexedHeadline(access),
      hint: filledInFunction(node, ctx)
        ? filledHint(map, node, ctx.sourceFile)
        : keys.length === 1 && only !== undefined
          ? registryHint(map, only.label)
          : indexedHint(
              map,
              key,
              declared,
              tableKind(node.expression, ctx),
              ctx.types.typeTextOf(node),
            ),
      related: declared === undefined ? [] : [keyTypeNote(map, declared)],
    });
    return;
  }
  const declared = keys.length === 1 ? undefined : declaredKeyType(node.argumentExpression, ctx);
  ctx.report({
    node,
    message: missingHeadline(
      map,
      missing.map((key) => key.label),
      access,
    ),
    hint: filledInFunction(node, ctx)
      ? filledHint(map, node, ctx.sourceFile)
      : keys.length === 1
        ? constantKeyHint(map)
        : missingHint(map, declared),
    related: declared === undefined ? [] : [keyTypeNote(map, declared)],
  });
}

export const lookupMissesKey = defineRule({
  kind: "file",
  meta: {
    description:
      'A lookup like `labels[status]` is typed as always present; a value with no entry gives `undefined`, and the page shows "undefined" or the next call throws.',
    summary: "a lookup like `labels[status]` with no entry for some value of the key",
    defaultSeverity: "error",
    tier: "core",
    group: "keys",
    fixNeedsStrictNulls: true,
    // A table typed too loosely is one cause: its fix makes every lookup into it checked.
    yieldsTo: ["ambiguous-table"],
    options: {
      ignore: option.strings({
        default: [],
        description: "Table names (globs like *_LABELS) whose lookups are not checked.",
      }),
    },
    explain: EXPLAIN,
  },
  check(ctx) {
    const visit = (node: ts.Node): void => {
      if (ts.isElementAccessExpression(node)) checkAccess(node, ctx.options.ignore, ctx);
      ts.forEachChild(node, visit);
    };
    visit(ctx.sourceFile);
  },
});
