// Sets of values as lists of atoms (model.ts `Atom`): what a property's validators accept, and
// what its type declares. Pure: the reader builds the atoms, the rules compare them.
import type { Location } from "@stateward/core";
import type { Atom, Declared, DtoField, Validator } from "./model.js";

export const ANY: Atom = { kind: "any" };

/** Every value but `null` and `undefined` (`@IsDefined()`). */
export const DEFINED: Atom[] = [
  { kind: "string" },
  { kind: "number", finite: false },
  { kind: "boolean" },
  { kind: "object" },
  { kind: "date" },
  { kind: "array", items: [ANY] },
];

function keyOf(atom: Atom): string {
  return JSON.stringify(atom);
}

/** The atoms of both lists, each once, in a stable order. */
export function unionOf(a: readonly Atom[], b: readonly Atom[]): Atom[] {
  const seen = new Map<string, Atom>();
  for (const atom of [...a, ...b]) {
    // Two `number` atoms differ only in `finite`: the wider one stands for both.
    if (atom.kind === "number") {
      const other = [...seen.values()].find((one) => one.kind === "number");
      if (other !== undefined) {
        if (other.finite && !atom.finite) {
          seen.delete(keyOf(other));
          seen.set(keyOf(atom), atom);
        }
        continue;
      }
    }
    seen.set(keyOf(atom), atom);
  }
  return [...seen.values()];
}

/** `each: true`: the value itself, or an array of such values. */
export function withArrays(atoms: readonly Atom[]): Atom[] {
  return atoms.length === 0 ? [] : unionOf(atoms, [{ kind: "array", items: [...atoms] }]);
}

function literalKind(value: string | number | boolean): "string" | "number" | "boolean" {
  return typeof value === "string" ? "string" : typeof value === "number" ? "number" : "boolean";
}

/** The values two atoms both hold, as one atom, or undefined when they hold none in common. */
function meet(a: Atom, b: Atom): Atom | undefined {
  if (a.kind === "any") return b;
  if (b.kind === "any") return a;
  if (a.kind === "literal" && b.kind === "literal") return a.value === b.value ? a : undefined;
  if (a.kind === "literal") return literalKind(a.value) === b.kind ? a : undefined;
  if (b.kind === "literal") return literalKind(b.value) === a.kind ? b : undefined;
  if (a.kind === "number" && b.kind === "number") {
    return { kind: "number", finite: a.finite || b.finite };
  }
  if (a.kind === "array" && b.kind === "array") {
    return { kind: "array", items: intersectionOf(a.items, b.items) };
  }
  if (a.kind === "class" && b.kind === "class") return a.name === b.name ? a : undefined;
  if (a.kind === "object" && (b.kind === "class" || b.kind === "date")) return b;
  if (b.kind === "object" && (a.kind === "class" || a.kind === "date")) return a;
  return a.kind === b.kind ? a : undefined;
}

/** The values both lists hold. */
export function intersectionOf(a: readonly Atom[], b: readonly Atom[]): Atom[] {
  return unionOf(
    a.flatMap((left) => b.flatMap((right) => meet(left, right) ?? [])),
    [],
  );
}

/** Whether every value of `atom` is among `declared`. */
export function contains(declared: readonly Atom[], atom: Atom): boolean {
  if (declared.some((one) => one.kind === "any")) return true;
  switch (atom.kind) {
    case "any":
      return false;
    case "literal":
      return declared.some(
        (one) =>
          (one.kind === "literal" && one.value === atom.value) ||
          one.kind === literalKind(atom.value),
      );
    case "date":
      return declared.some((one) => one.kind === "date" || one.kind === "object");
    case "class":
      return declared.some(
        (one) => (one.kind === "class" && one.name === atom.name) || one.kind === "object",
      );
    case "array":
      return declared.some(
        (one) => one.kind === "array" && atom.items.every((item) => contains(one.items, item)),
      );
    case "string":
    case "number":
    case "boolean":
    case "object":
    case "null":
    case "undefined":
      return declared.some((one) => one.kind === atom.kind);
    default: {
      const unreachable: never = atom;
      return unreachable;
    }
  }
}

/** Whether some value of `atom` is among `atoms`. */
export function overlaps(atoms: readonly Atom[], atom: Atom): boolean {
  return atoms.some((one) => meet(one, atom) !== undefined);
}

/** The pipe's settings that change what the validators accept. */
export type Pass = {
  /** `transformOptions.enableImplicitConversion` on a pipe that runs. */
  implicit: boolean;
};

/** What a property's validators accept, for one pipe setting. */
export type Accepted =
  | { kind: "unread"; validators: Extract<Validator, { kind: "unread" }>[] }
  | { kind: "none" }
  /** A constraint whose `validate` states no type: what it accepts is not known. */
  | { kind: "untyped-constraint"; constraint: string; location: Location }
  /** `@ValidateNested()` without `@Type`: the nested object is not an instance, so not validated. */
  | { kind: "nested-without-type"; written: string; className: string }
  | {
      kind: "set";
      atoms: Atom[];
      /** The values the validators accept before `@IsOptional()` lets `null` and `undefined` skip them. */
      checked: Atom[];
      optional: Extract<Validator, { kind: "optional" }> | undefined;
      nested: boolean;
      /** The numeric enum names `@IsEnum` lets through. */
      names: Atom[];
      /** Literals a validator rejects although `atoms` hold their kind: `""` under `@IsNotEmpty()`. */
      rejects: Atom[];
    };

function className(declared: Declared): string {
  for (const atom of declared.atoms) {
    if (atom.kind === "class") return atom.name;
    if (atom.kind === "array") {
      const item = atom.items.find((one) => one.kind === "class");
      if (item?.kind === "class") return item.name;
    }
  }
  return declared.text;
}

/** What `field`'s validators accept under `pass`. */
export function acceptedOf(field: DtoField, pass: Pass): Accepted {
  const unread = field.validators.filter(
    (validator): validator is Extract<Validator, { kind: "unread" }> => validator.kind === "unread",
  );
  if (unread.length > 0) return { kind: "unread", validators: unread };
  const untyped = field.validators.find((validator) => validator.kind === "untyped-constraint");
  if (untyped !== undefined) {
    return {
      kind: "untyped-constraint",
      constraint: untyped.constraint,
      location: untyped.location,
    };
  }
  if (field.validators.length === 0) return { kind: "none" };
  let checked: Atom[] = [ANY];
  let optional: Extract<Validator, { kind: "optional" }> | undefined;
  let nested = false;
  let names: Atom[] = [];
  let rejects: Atom[] = [];
  for (const validator of field.validators) {
    switch (validator.kind) {
      case "set": {
        // Implicit conversion turns a name into `NaN` first (the enum's metadata is `Number`).
        const own = pass.implicit ? [] : validator.names;
        names = unionOf(names, own);
        checked = intersectionOf(checked, unionOf(validator.atoms, own));
        rejects = unionOf(rejects, validator.rejects);
        break;
      }
      case "nested": {
        // Implicit conversion builds the instance from the metadata type, unless it is `Array`.
        const type =
          validator.type ??
          (pass.implicit && !field.metadataArray ? className(field.declared) : null);
        if (type === null) {
          return {
            kind: "nested-without-type",
            written: validator.written,
            className: className(field.declared),
          };
        }
        nested = true;
        // `@Type(() => Base, { discriminator })` builds one of the sub-types, which are validated.
        const subTypes = field.conversions.flatMap((conversion) =>
          conversion.kind === "type" ? conversion.subTypes : [],
        );
        const instances: Atom[] = (subTypes.length > 0 ? subTypes : [type]).map((name) => ({
          kind: "class",
          name,
        }));
        checked = intersectionOf(checked, [
          ...instances,
          { kind: "array", items: instances },
          { kind: "undefined" },
        ]);
        break;
      }
      case "optional":
        if (optional === undefined || validator.skips === "nullish") optional = validator;
        break;
      case "unread":
      case "untyped-constraint":
        break;
      default: {
        const unreachable: never = validator;
        return unreachable;
      }
    }
  }
  const skipped: Atom[] =
    optional === undefined
      ? []
      : optional.skips === "nullish"
        ? [{ kind: "null" }, { kind: "undefined" }]
        : [{ kind: "undefined" }];
  checked = checked.filter((atom) => !rejects.some((one) => keyOf(one) === keyOf(atom)));
  return {
    kind: "set",
    atoms: unionOf(checked, skipped),
    checked,
    optional,
    nested,
    names: intersectionOf(names, checked),
    rejects,
  };
}

/** Whether the validators accept some value of `member`: it overlaps them and is not rejected. */
export function acceptsSome(accepted: Extract<Accepted, { kind: "set" }>, member: Atom): boolean {
  return (
    overlaps(accepted.atoms, member) &&
    !accepted.rejects.some((one) => keyOf(one) === keyOf(member))
  );
}

/** One atom in words, for a headline: "any string", `"paid"`, `null`. */
function phrase(atom: Atom): string {
  switch (atom.kind) {
    case "any":
      return "any value";
    case "string":
      return "any string";
    case "number":
      return "any number";
    case "boolean":
      return "any boolean";
    case "literal":
      return `\`${atom.label}\``;
    case "date":
      return "any `Date`";
    case "object":
      return "any object";
    case "class":
      return `a \`${atom.name}\``;
    case "array":
      return "an array";
    case "null":
      return "`null`";
    case "undefined":
      return "`undefined`";
    default: {
      const unreachable: never = atom;
      return unreachable;
    }
  }
}

/** "a, b and c". */
export function listed(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1] ?? ""}`;
}

/** Atoms in words: "any string", "`undefined` and an array". */
export function phrased(atoms: readonly Atom[]): string {
  const kinds = new Set(atoms.map((atom) => atom.kind));
  if (
    kinds.has("any") ||
    (["string", "number", "boolean", "object"] as const).every((kind) => kinds.has(kind))
  ) {
    return "any value";
  }
  return listed(atoms.map(phrase));
}

/** One atom as a type, short, for `stateward routes`: `string`, `"paid"`, `Address[]`. */
export function typeText(atom: Atom): string {
  switch (atom.kind) {
    case "any":
      return "any";
    case "number":
      return atom.finite ? "number (finite)" : "number";
    case "literal":
      return atom.label;
    case "date":
      return "Date";
    case "class":
      return atom.name;
    case "array": {
      const items = atom.items.map(typeText);
      const item = items.length === 1 ? (items[0] ?? "") : `(${items.join(" | ")})`;
      return `${item}[]`;
    }
    case "string":
    case "boolean":
    case "object":
    case "null":
    case "undefined":
      return atom.kind;
    default: {
      const unreachable: never = atom;
      return unreachable;
    }
  }
}

export function typesText(atoms: readonly Atom[]): string {
  return atoms.some((atom) => atom.kind === "any") ? "any" : atoms.map(typeText).join(" | ");
}
