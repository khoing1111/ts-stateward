import { applyDecorators } from "@nestjs/common";
import { IsNotEmpty, IsString, registerDecorator, ValidatorConstraint } from "class-validator";
import type { ValidationOptions, ValidatorConstraintInterface } from "class-validator";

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

// Probe slice2.ts P12: `applyDecorators` of class-validator decorators validates (`{ name: 5 }` → 400).
export const IsName = () => applyDecorators(IsString(), IsNotEmpty());

/** Documentation only: not a validator, beside one. */
export function Label(_text: string): PropertyDecorator {
  return () => undefined;
}
