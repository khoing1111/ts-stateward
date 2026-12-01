// One SQL tokenizer for the pack. It reads SQL text with slots in it (the `${…}` of a template
// literal, or a value joined with `+`), says whether a statement only reads, and reads the unique
// sets a migration's SQL creates. Rules ask it; none keeps a regex of SQL shapes of its own.
import ts from "@stateward/core/typescript";
import type { FileContext } from "@stateward/core";
import { declaredAs, isConst, literalText, unwrapped } from "./typeorm.js";

/** A piece of SQL text: written text, or a slot that a value fills. */
export type Piece = { kind: "text"; text: string } | { kind: "slot"; node: ts.Expression };

type Token =
  | { kind: "word"; text: string; lower: string }
  | { kind: "string" }
  | { kind: "quoted"; text: string }
  | { kind: "number" }
  | { kind: "param" }
  | { kind: "op"; text: string }
  /** A slot standing as its own token. */
  | { kind: "slot" };

/** A letter outside ASCII, which SQL allows in a name. */
function isWide(char: string): boolean {
  return char !== "" && char.charCodeAt(0) > 127;
}

function isWordStart(char: string): boolean {
  return /[A-Za-z_]/.test(char) || isWide(char);
}

function isWordPart(char: string): boolean {
  return /[\w$]/.test(char) || isWide(char);
}

/** A character that makes a slot next to it part of a name: `users_${suffix}`. */
function isNamePart(char: string): boolean {
  return /\w/.test(char) || isWide(char);
}
const OPERATORS = [
  "::",
  "<>",
  "!=",
  "<=",
  ">=",
  "||",
  "->>",
  "->",
  "=",
  "<",
  ">",
  "(",
  ")",
  ",",
  ".",
  ";",
  "+",
  "-",
  "*",
  "/",
  "%",
  "[",
  "]",
  ":",
  "@",
  "&",
  "|",
  "^",
  "~",
  "!",
  "#",
];

/** Where the lexer stands: in plain SQL, or inside a construct that runs on. */
type State =
  | { kind: "plain" }
  | { kind: "string"; close: string; backslash: boolean }
  | { kind: "quoted"; close: string; text: string }
  | { kind: "line-comment" }
  | { kind: "block-comment" }
  | { kind: "dollar"; tag: string };

/** Splits the pieces into tokens as a database reads them, keeping each slot's place. */
function lex(pieces: readonly Piece[]): Token[] {
  const tokens: Token[] = [];
  let state: State = { kind: "plain" };
  /** Whether the text right before a slot ends in a name: `users_${suffix}`. */
  let wordBefore = false;
  let pendingSlot = false;
  for (const piece of pieces) {
    if (piece.kind === "slot") {
      // A slot inside a text, or run on to a name, is no token of its own.
      if (state.kind !== "string" && !wordBefore) {
        tokens.push({ kind: "slot" });
        pendingSlot = true;
      }
      continue;
    }
    const text = piece.text;
    let index = 0;
    // Text right after a slot that runs on as a word (`${prefix}_users`) makes it part of a name.
    if (pendingSlot && state.kind === "plain" && isNamePart(text.charAt(0))) tokens.pop();
    pendingSlot = false;
    while (index < text.length) {
      const char = text.charAt(index);
      const rest = text.slice(index);
      if (state.kind === "string") {
        if (state.backslash && char === "\\") index += 2;
        else if (char === state.close && text.charAt(index + 1) === state.close) index += 2;
        else if (char === state.close) {
          state = { kind: "plain" };
          tokens.push({ kind: "string" });
          index += 1;
        } else index += 1;
        continue;
      }
      if (state.kind === "quoted") {
        if (char === state.close && text.charAt(index + 1) === state.close) {
          state = { kind: "quoted", close: state.close, text: state.text + char };
          index += 2;
        } else if (char === state.close) {
          tokens.push({ kind: "quoted", text: state.text });
          state = { kind: "plain" };
          index += 1;
        } else {
          state = { kind: "quoted", close: state.close, text: state.text + char };
          index += 1;
        }
        continue;
      }
      if (state.kind === "line-comment") {
        if (char === "\n") state = { kind: "plain" };
        index += 1;
        continue;
      }
      if (state.kind === "block-comment") {
        if (rest.startsWith("*/")) {
          state = { kind: "plain" };
          index += 2;
        } else index += 1;
        continue;
      }
      if (state.kind === "dollar") {
        if (rest.startsWith(state.tag)) {
          index += state.tag.length;
          state = { kind: "plain" };
          tokens.push({ kind: "string" });
        } else index += 1;
        continue;
      }
      if (/\s/.test(char)) {
        index += 1;
        continue;
      }
      if (rest.startsWith("--")) {
        state = { kind: "line-comment" };
        index += 2;
        continue;
      }
      if (rest.startsWith("/*")) {
        state = { kind: "block-comment" };
        index += 2;
        continue;
      }
      if (char === "'") {
        state = { kind: "string", close: char, backslash: false };
        index += 1;
        continue;
      }
      // `E'it\'s'`: PostgreSQL's escaped text, where a backslash escapes the next character.
      if ((char === "E" || char === "e") && text.charAt(index + 1) === "'") {
        state = { kind: "string", close: "'", backslash: true };
        index += 2;
        continue;
      }
      if (char === '"' || char === "`") {
        state = { kind: "quoted", close: char, text: "" };
        index += 1;
        continue;
      }
      if (char === "[" && /^\[[^\]\s,]+\]/.test(rest) && !/^\[\d/.test(rest)) {
        // A SQL Server name in brackets: `[dbo]`.
        const close = rest.indexOf("]");
        tokens.push({ kind: "quoted", text: rest.slice(1, close) });
        index += close + 1;
        continue;
      }
      const dollar = /^\$([A-Za-z_]\w*)?\$/.exec(rest);
      if (dollar !== null) {
        state = { kind: "dollar", tag: dollar[0] };
        index += dollar[0].length;
        continue;
      }
      const param = /^(?:\$\d+|:\.\.\.[A-Za-z_]\w*|:[A-Za-z_]\w*|\?|@\d+)/.exec(rest);
      if (param !== null) {
        tokens.push({ kind: "param" });
        index += param[0].length;
        continue;
      }
      const number = /^\d+(?:\.\d+)?(?:e[+-]?\d+)?/i.exec(rest);
      if (number !== null) {
        tokens.push({ kind: "number" });
        index += number[0].length;
        continue;
      }
      if (isWordStart(char)) {
        let end = index + 1;
        while (end < text.length && isWordPart(text.charAt(end))) end += 1;
        const word = text.slice(index, end);
        tokens.push({ kind: "word", text: word, lower: word.toLowerCase() });
        index = end;
        continue;
      }
      const op = OPERATORS.find((one) => rest.startsWith(one)) ?? char;
      tokens.push({ kind: "op", text: op });
      index += op.length;
    }
    const last = text.charAt(text.length - 1);
    wordBefore = state.kind === "plain" && isNamePart(last);
  }
  return tokens;
}

function isOp(token: Token | undefined, text: string): boolean {
  return token?.kind === "op" && token.text === text;
}

function isWord(token: Token | undefined, ...words: string[]): boolean {
  return token?.kind === "word" && words.includes(token.lower);
}

/** The index of the `)` that closes the `(` at `open`; the last index when it is not closed. */
function closing(tokens: readonly Token[], open: number): number {
  let depth = 0;
  for (let index = open; index < tokens.length; index++) {
    if (isOp(tokens[index], "(")) depth += 1;
    if (isOp(tokens[index], ")")) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return tokens.length - 1;
}

/** The pieces of a template or a `+` chain of strings; undefined for anything else. */
export function piecesOf(node: ts.Expression): Piece[] | undefined {
  const bare = unwrapped(node);
  const text = literalText(bare);
  if (text !== undefined) return [{ kind: "text", text }];
  if (ts.isTemplateExpression(bare)) {
    const pieces: Piece[] = [{ kind: "text", text: bare.head.text }];
    for (const span of bare.templateSpans) {
      pieces.push(
        { kind: "slot", node: span.expression },
        { kind: "text", text: span.literal.text },
      );
    }
    return pieces;
  }
  if (ts.isBinaryExpression(bare) && bare.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const flatten = (part: ts.Expression): Piece[] => {
      const inner = unwrapped(part);
      if (ts.isBinaryExpression(inner) && inner.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        return [...flatten(inner.left), ...flatten(inner.right)];
      }
      return piecesOf(inner) ?? [{ kind: "slot", node: inner }];
    };
    const pieces = flatten(bare);
    // A `+` with no written text is arithmetic or joins strings built elsewhere.
    return pieces.some((piece) => piece.kind === "text") ? pieces : undefined;
  }
  return undefined;
}

/** The SQL argument as written, or what a `const` of the project holds. */
export function sqlOf(ctx: FileContext, argument: ts.Expression): ts.Expression {
  const bare = unwrapped(argument);
  if (!ts.isIdentifier(bare)) return bare;
  const declared = declaredAs(ctx.types, bare);
  if (
    declared.kind === "own" &&
    ts.isVariableDeclaration(declared.node) &&
    isConst(declared.node) &&
    declared.node.initializer !== undefined
  ) {
    return unwrapped(declared.node.initializer);
  }
  return bare;
}

/**
 * The words that make a statement change data, wherever they stand: a data-changing CTE
 * (`WITH d AS (DELETE … RETURNING *) SELECT …`) is a write.
 */
const WRITES: ReadonlySet<string> = new Set(["insert", "update", "delete", "merge"]);

/** The words that start a statement that only reads. */
const READ_STARTS: ReadonlySet<string> = new Set(["select", "values", "show", "table", "with"]);

/** Whether SQL text only reads: each statement starts with a read and no word of it writes. */
export function textIsSelect(pieces: readonly Piece[]): boolean | "unread" {
  const tokens = lex(pieces);
  let start = true;
  let any = false;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token === undefined) continue;
    if (isOp(token, ";")) {
      start = true;
      continue;
    }
    if (start && isOp(token, "(")) continue;
    if (start) {
      if (token.kind !== "word") return "unread";
      if (!READ_STARTS.has(token.lower)) return false;
      start = false;
      any = true;
      continue;
    }
    if (token.kind !== "word") continue;
    // `SELECT … INTO backup FROM t` creates a table.
    if (token.lower === "into") return false;
    if (!WRITES.has(token.lower)) continue;
    // `FOR UPDATE`, `FOR NO KEY UPDATE`: a read that locks rows.
    if (token.lower === "update" && isWord(tokens[index - 1], "for", "key")) continue;
    return false;
  }
  return any ? true : "unread";
}

/** Whether the SQL of a `query(…)` only reads; "unread" when its text cannot be read. */
export function isSelect(ctx: FileContext, sql: ts.Expression | undefined): boolean | "unread" {
  if (sql === undefined) return "unread";
  const pieces = piecesOf(sqlOf(ctx, sql));
  return pieces === undefined ? "unread" : textIsSelect(pieces);
}

/** A unique set of columns a migration creates on a table. */
export type UniqueSet = { table: string; columns: string[] };

/** A name as SQL writes it, without quotes or schema, from token `at`; with the index after it. */
function nameAt(tokens: readonly Token[], at: number): { name: string; next: number } | undefined {
  let index = at;
  let name: string | undefined;
  for (;;) {
    const token = tokens[index];
    if (token?.kind === "word") name = token.text;
    else if (token?.kind === "quoted") name = token.text;
    else return name === undefined ? undefined : { name, next: index };
    index += 1;
    if (!isOp(tokens[index], ".")) return { name, next: index };
    index += 1;
  }
}

/** The column names of a group `( "a", "b" )` at `open`; undefined when an item is an expression. */
function columnsAt(tokens: readonly Token[], open: number): string[] | undefined {
  if (!isOp(tokens[open], "(")) return undefined;
  const close = closing(tokens, open);
  const columns: string[] = [];
  let index = open + 1;
  while (index < close) {
    const name = nameAt(tokens, index);
    if (name === undefined) return undefined;
    columns.push(name.name);
    index = name.next;
    while (isWord(tokens[index], "asc", "desc", "nulls", "first", "last")) index += 1;
    if (isOp(tokens[index], ",")) index += 1;
    else if (index !== close) return undefined;
  }
  return columns;
}

/** Skips the words given, in order, when they are all there. */
function skip(tokens: readonly Token[], at: number, ...words: string[]): number {
  return words.every((word, offset) => isWord(tokens[at + offset], word)) ? at + words.length : at;
}

/** A `UNIQUE (…)` or `PRIMARY KEY (…)` constraint at `at`, after an optional `CONSTRAINT name`. */
function constraintAt(tokens: readonly Token[], at: number): string[] | undefined {
  let index = at;
  if (isWord(tokens[index], "constraint")) index = nameAt(tokens, index + 1)?.next ?? index;
  if (isWord(tokens[index], "unique")) index += 1;
  else if (isWord(tokens[index], "primary") && isWord(tokens[index + 1], "key")) index += 2;
  else return undefined;
  return columnsAt(tokens, index);
}

/** The unique sets of `CREATE UNIQUE INDEX … ON table (…)`, from the `CREATE` at `at`. */
function uniqueIndex(tokens: readonly Token[], at: number): UniqueSet | undefined {
  if (!isWord(tokens[at + 1], "unique") || !isWord(tokens[at + 2], "index")) return undefined;
  let index = skip(tokens, at + 3, "concurrently");
  index = skip(tokens, index, "if", "not", "exists");
  if (!isWord(tokens[index], "on")) index = nameAt(tokens, index)?.next ?? index;
  if (!isWord(tokens[index], "on")) return undefined;
  index = skip(tokens, index + 1, "only");
  const table = nameAt(tokens, index);
  if (table === undefined) return undefined;
  index = table.next;
  if (isWord(tokens[index], "using")) index += 2;
  const columns = columnsAt(tokens, index);
  return columns === undefined ? undefined : { table: table.name, columns };
}

/** The unique sets of `ALTER TABLE t ADD … UNIQUE (…)`, from the `ALTER` at `at`. */
function alterTable(tokens: readonly Token[], at: number): UniqueSet[] {
  if (!isWord(tokens[at + 1], "table")) return [];
  let index = skip(tokens, at + 2, "if", "exists");
  index = skip(tokens, index, "only");
  const table = nameAt(tokens, index);
  if (table === undefined) return [];
  const sets: UniqueSet[] = [];
  for (index = table.next; index < tokens.length && !isOp(tokens[index], ";"); index++) {
    if (!isWord(tokens[index], "add")) continue;
    const columns = constraintAt(tokens, index + 1);
    if (columns !== undefined) sets.push({ table: table.name, columns });
  }
  return sets;
}

/** The unique sets of `CREATE TABLE t (…)`: its constraints and its columns' own `UNIQUE`. */
function createTable(tokens: readonly Token[], at: number): UniqueSet[] {
  if (!isWord(tokens[at + 1], "table")) return [];
  const table = nameAt(tokens, skip(tokens, at + 2, "if", "not", "exists"));
  if (table === undefined || !isOp(tokens[table.next], "(")) return [];
  const open = table.next;
  const close = closing(tokens, open);
  const sets: UniqueSet[] = [];
  let partStart = open + 1;
  let depth = 0;
  for (let index = open + 1; index <= close; index++) {
    if (isOp(tokens[index], "(")) depth += 1;
    if (isOp(tokens[index], ")") && index !== close) depth -= 1;
    if ((depth === 0 && isOp(tokens[index], ",")) || index === close) {
      const constraint = constraintAt(tokens, partStart);
      if (constraint !== undefined) sets.push({ table: table.name, columns: constraint });
      else {
        const column = nameAt(tokens, partStart);
        let own = false;
        let inner = 0;
        for (let one = partStart; one < index; one++) {
          if (isOp(tokens[one], "(")) inner += 1;
          if (isOp(tokens[one], ")")) inner -= 1;
          if (inner !== 0) continue;
          if (isWord(tokens[one], "unique")) own = true;
          if (isWord(tokens[one], "primary") && isWord(tokens[one + 1], "key")) own = true;
        }
        if (column !== undefined && own) sets.push({ table: table.name, columns: [column.name] });
      }
      partStart = index + 1;
    }
  }
  return sets;
}

/** The unique sets SQL text creates: `CREATE UNIQUE INDEX`, `UNIQUE (…)` in a table or an `ALTER`. */
export function uniqueSetsIn(sql: string): UniqueSet[] {
  const tokens = lex([{ kind: "text", text: sql }]);
  const sets: UniqueSet[] = [];
  tokens.forEach((token, at) => {
    if (isWord(token, "create")) {
      const index = uniqueIndex(tokens, at);
      if (index !== undefined) sets.push(index);
      sets.push(...createTable(tokens, at));
    }
    if (isWord(token, "alter")) sets.push(...alterTable(tokens, at));
  });
  return sets;
}
