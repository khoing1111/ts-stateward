import { registerDecorator, ValidatorConstraint } from "class-validator";
import type { ValidationOptions, ValidatorConstraintInterface } from "class-validator";

// Probe slice2.ts P12: a decorator built on `registerDecorator` validates (`{ slug: 5 }` → 400).
@ValidatorConstraint({ name: "isSlug" })
export class IsSlugConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): value is string {
    return typeof value === "string" && /^[a-z-]+$/.test(value);
  }
}

export function IsSlug(options?: ValidationOptions): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      target: object.constructor,
      propertyName: String(propertyName),
      options,
      validator: IsSlugConstraint,
    });
  };
}

function makeValidator(_name: string): () => PropertyDecorator {
  return () => () => undefined;
}

/** A decorator made by a factory call: stateward cannot read what it accepts. */
export const IsTenantId = makeValidator("tenant");
