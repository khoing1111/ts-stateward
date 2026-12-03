import ts from "@stateward/core/typescript";
import type { TypeQueries } from "@stateward/core";

/**
 * Every identifier of a file by its text, in source order, with each one's symbol asked once.
 * The rule finds the references to each parameter of each function, and to each local name a
 * value stated owned is given to: with one index per file that is a lookup by name instead of a
 * walk of the body per name, which nested functions made O(depth x parameters x nodes).
 */
export type IdentifierIndex = {
  /**
   * The identifiers named `name` inside `node` (itself included) that are not the name of a
   * property access (`x.name`) and whose symbol is `id`, in source order.
   */
  referencesIn(node: ts.Node, name: string, id: string): ts.Identifier[];
  /** Every identifier named `name` in the file other than `except` whose symbol is `id`, in source order. */
  usesOf(except: ts.Identifier, id: string): ts.Identifier[];
  /** The id of the symbol at `identifier`, asked of the checker the first time only. */
  symbolId(identifier: ts.Identifier): string | undefined;
};

/** The identifiers of a parsed file by text, in the order `forEachChild` meets them. */
function identifiersByName(
  sourceFile: ts.SourceFile,
): ReadonlyMap<string, readonly ts.Identifier[]> {
  const index = new Map<string, ts.Identifier[]>();
  const walk = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) {
      const list = index.get(node.text);
      if (list === undefined) index.set(node.text, [node]);
      else list.push(node);
    }
    ts.forEachChild(node, walk);
  };
  walk(sourceFile);
  return index;
}

/** Whether `node` is `outer` or inside it. */
function isWithin(node: ts.Node, outer: ts.Node): boolean {
  if (node.pos < outer.pos || node.end > outer.end) return false;
  // Nodes never overlap, so a node in the range is inside, unless it is empty (a missing name
  // after a parse error) and sits at the range's edge: then its parents tell.
  if (node.pos !== node.end) return true;
  let at: ts.Node = node;
  while (at !== outer) {
    if (ts.isSourceFile(at)) return false;
    at = at.parent;
  }
  return true;
}

/**
 * The index of one file, for one checker, built when first asked and let go with the summary:
 * its symbols are asked lazily, in the order the rule needs them, so the type questions are the
 * ones a walk per name asked, each once.
 */
export function identifierIndex(sourceFile: ts.SourceFile, types: TypeQueries): IdentifierIndex {
  let names: ReadonlyMap<string, readonly ts.Identifier[]> | undefined;
  const named = (name: string): readonly ts.Identifier[] =>
    (names ??= identifiersByName(sourceFile)).get(name) ?? [];
  const symbols = new Map<ts.Identifier, string | undefined>();
  const symbolId = (identifier: ts.Identifier): string | undefined => {
    if (symbols.has(identifier)) return symbols.get(identifier);
    const id = types.symbolAt(identifier)?.id;
    symbols.set(identifier, id);
    return id;
  };
  return {
    symbolId,
    referencesIn(node, name, id) {
      return named(name).filter((identifier) => {
        if (!isWithin(identifier, node)) return false;
        const parent = identifier.parent;
        if (ts.isPropertyAccessExpression(parent) && parent.name === identifier) return false;
        return symbolId(identifier) === id;
      });
    },
    usesOf(except, id) {
      return named(except.text).filter(
        (identifier) => identifier !== except && symbolId(identifier) === id,
      );
    },
  };
}
