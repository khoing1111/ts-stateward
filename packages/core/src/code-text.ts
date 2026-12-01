/**
 * Code shown on one line, in a message or a `coverage --facts` line. The code is read token by
 * token with the TypeScript scanner, so the text of a string, a template or a comment is never
 * joined to its neighbour: only the white space between tokens changes.
 */
import ts from "typescript";

/** The white space between two tokens: none, spaces only, or a run with a line break. */
type Gap = "none" | "space" | "line";

const MEMBER_ACCESS = new Set([ts.SyntaxKind.DotToken, ts.SyntaxKind.QuestionDotToken]);
const OPENING = new Set([ts.SyntaxKind.OpenParenToken, ts.SyntaxKind.OpenBracketToken]);
const CLOSING = new Set([ts.SyntaxKind.CloseParenToken, ts.SyntaxKind.CloseBracketToken]);

/**
 * `code` on one line, as it would be written on one: no white space next to a `.` or `?.`
 * (`z.object`, not `z .object`); a line break after `(` or `[`, or before `)`, `]` or `,`, is
 * removed, with a trailing comma before a closing bracket; any other run of white space, inside a
 * token too, is one space.
 */
export function codeOnOneLine(code: string): string {
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    false,
    ts.LanguageVariant.Standard,
    code,
  );
  const parts: string[] = [];
  // The brace depth at which each open template substitution (`${`) started.
  const substitutions: number[] = [];
  let depth = 0;
  let gap: Gap = "none";
  let previous: ts.SyntaxKind | undefined;
  for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scanner.scan()) {
    if (kind === ts.SyntaxKind.NewLineTrivia) {
      gap = "line";
      continue;
    }
    if (kind === ts.SyntaxKind.WhitespaceTrivia) {
      if (gap === "none") gap = "space";
      continue;
    }
    if (kind === ts.SyntaxKind.OpenBraceToken) depth += 1;
    else if (kind === ts.SyntaxKind.CloseBraceToken) {
      if (substitutions.at(-1) === depth) {
        kind = scanner.reScanTemplateToken(false);
        if (kind === ts.SyntaxKind.TemplateTail) substitutions.pop();
      } else depth -= 1;
    } else if (kind === ts.SyntaxKind.TemplateHead) substitutions.push(depth);
    if (gap === "line" && previous === ts.SyntaxKind.CommaToken && CLOSING.has(kind)) parts.pop();
    else if (previous !== undefined && gap !== "none" && !joined(previous, kind, gap)) {
      parts.push(" ");
    }
    parts.push(scanner.getTokenText().replace(/\s+/g, " "));
    previous = kind;
    gap = "none";
  }
  return parts.join("").trim();
}

/** Whether the white space between two tokens is dropped. */
function joined(previous: ts.SyntaxKind, next: ts.SyntaxKind, gap: Gap): boolean {
  if (MEMBER_ACCESS.has(previous) || MEMBER_ACCESS.has(next)) return true;
  if (gap !== "line") return false;
  return OPENING.has(previous) || CLOSING.has(next) || next === ts.SyntaxKind.CommaToken;
}
