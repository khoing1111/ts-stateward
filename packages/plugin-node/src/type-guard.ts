import type { TypeShape } from "@stateward/core";

/** An object shape: what a generated guard function checks. */
type ObjectShape = Extract<TypeShape, { kind: "object" }>;

/** The guard's name for a type: `isOrder` for `Order`. */
export function guardName(typeName: string): string {
  return `is${typeName.charAt(0).toUpperCase()}${typeName.slice(1)}`;
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

function read(owner: string, property: string): string {
  return IDENTIFIER.test(property)
    ? `${owner}.${property}`
    : `${owner}[${JSON.stringify(property)}]`;
}

/** How the guards say what they checked: as the type (`value is Order`), or as a `boolean`. */
export type GuardReturns = "predicate" | "boolean";

/** Whether a value of the shape may be `undefined`: its key may then be missing after JSON. */
function allowsUndefined(shape: TypeShape): boolean {
  return (
    shape.kind === "union" &&
    shape.members.some((member) => member.kind === "literal" && member.literal.value === undefined)
  );
}

function capitalized(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

/**
 * The guard functions for an object type, the first one for the type itself: a function per object
 * type it holds, by the type's identity. A nested guard is named after its type (`isAddress`), or
 * after its owner and property when it has no name or another type took that name
 * (`isOrderLines`, `isOrderBillingAddress`). Nested guards return `boolean` with
 * `nested: "boolean"`, for types the file cannot name.
 */
export function guardFunctions(
  shape: ObjectShape,
  top: { readonly name: string; readonly text: string },
  nested: GuardReturns,
  taken: ReadonlySet<string>,
): string {
  const functions = new Map<string, string>();
  /** The guard function of each object type, by the type's identity. */
  const names = new Map<string, string>();

  const freeName = (wanted: string): string => {
    let candidate = wanted;
    for (let count = 2; functions.has(candidate) || taken.has(candidate); count += 1) {
      candidate = `${wanted}${String(count)}`;
    }
    return candidate;
  };

  const objectGuard = (
    object: ObjectShape,
    functionName: string,
    returns: GuardReturns,
    text: string = object.text,
  ): void => {
    names.set(object.id, functionName);
    // Held first, so a type that holds itself calls its own guard.
    functions.set(functionName, "");
    const checks = ['typeof value === "object"', "value !== null"];
    for (const property of object.properties) {
      const key = JSON.stringify(property.name);
      const check = valueCheck(
        read("value", property.name),
        property.shape,
        `${functionName}${capitalized(property.name)}`,
        1,
      );
      const optional = property.optional || allowsUndefined(property.shape);
      checks.push(
        optional ? `(!(${key} in value) || ${check})` : `${key} in value`,
        ...(optional ? [] : [check]),
      );
    }
    const type = returns === "predicate" ? `value is ${text}` : "boolean";
    functions.set(
      functionName,
      [
        `function ${functionName}(value: unknown): ${type} {`,
        "  return (",
        `    ${checks.join(" &&\n    ")}`,
        "  );",
        "}",
      ].join("\n"),
    );
  };

  const valueCheck = (
    value: string,
    shape: TypeShape,
    nestedName: string,
    depth: number,
  ): string => {
    switch (shape.kind) {
      case "primitive":
        return `typeof ${value} === "${shape.name}"`;
      case "literal": {
        const literal = shape.literal.value;
        return `${value} === ${literal === undefined ? "undefined" : JSON.stringify(literal)}`;
      }
      case "union":
        return `(${shape.members
          .map((member) => valueCheck(value, member, nestedName, depth))
          .join(" || ")})`;
      case "array": {
        const item = depth === 1 ? "item" : `item${String(depth)}`;
        return `(Array.isArray(${value}) && ${value}.every((${item}: unknown) => ${valueCheck(
          item,
          shape.element,
          nestedName,
          depth + 1,
        )}))`;
      }
      case "object": {
        const known = names.get(shape.id);
        if (known !== undefined) return `${known}(${value})`;
        const own = shape.name === undefined ? undefined : guardName(shape.name);
        const functionName = freeName(
          own === undefined
            ? nestedName
            : functions.has(own) || taken.has(own)
              ? `${nestedName}${capitalized(shape.name ?? "")}`
              : own,
        );
        objectGuard(shape, functionName, nested);
        return `${functionName}(${value})`;
      }
      case "recursive":
        return `${names.get(shape.id) ?? guardName(shape.name)}(${value})`;
    }
  };

  objectGuard(shape, top.name, "predicate", top.text);
  return [...functions.values()].join("\n\n");
}
