import { IsObject, registerDecorator, Validate, ValidatorConstraint } from "class-validator";
import type { ValidationOptions, ValidatorConstraintInterface } from "class-validator";

export type BulkTagAction = "add" | "remove";

// insight-service (batch 1, #5): the constraint checks every value, but its `validate` states no
// type, so what it accepts is not known.
@ValidatorConstraint({ name: "isBulkTagChanges" })
export class IsBulkTagChangesConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return (
      typeof value === "object" &&
      value !== null &&
      Object.values(value).every((action) => action === "add" || action === "remove")
    );
  }
}

// The same check, with the type it proves stated.
@ValidatorConstraint({ name: "isCheckedBulkTagChanges" })
export class IsCheckedBulkTagChangesConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): value is Record<number, BulkTagAction> {
    return (
      typeof value === "object" &&
      value !== null &&
      Object.values(value).every((action) => action === "add" || action === "remove")
    );
  }
}

@ValidatorConstraint({ name: "isLabel" })
export class IsLabelConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): value is string {
    return typeof value === "string";
  }
}

export class BulkTagDto {
  @IsObject()
  @Validate(IsBulkTagChangesConstraint)
  changes!: Record<number, BulkTagAction>;
}

export class CheckedBulkTagDto {
  @IsObject()
  @Validate(IsCheckedBulkTagChangesConstraint)
  changes!: Record<number, BulkTagAction>;
}

// Without a constraint, class-validator does not check the record's values.
export class PlainBulkTagDto {
  @IsObject()
  changes!: Record<number, BulkTagAction>;
}

// insight-service re-test (R108, #4): with `unknown` (or `any`) values there is nothing to
// validate per value, and `@IsObject()` checks the object.
export class MetadataDto {
  @IsObject()
  metadata!: Record<string, unknown>;

  @IsObject()
  extra!: { [key: string]: any };

  // The twin: its values are typed, and nothing checks them.
  @IsObject()
  labels!: Record<string, string>;
}

// A constraint that states another type than the property's.
export class LabelDto {
  @Validate(IsLabelConstraint)
  label!: number;
}

// A decorator made with `registerDecorator` reads its constraint the same way.
@ValidatorConstraint({ name: "isTagName" })
export class IsTagNameConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return typeof value === "string" && value.length > 0;
  }
}

export function IsTagName(options?: ValidationOptions): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      target: object.constructor,
      propertyName: String(propertyName),
      options,
      validator: IsTagNameConstraint,
    });
  };
}

export class RenameTagDto {
  @IsTagName()
  name!: string;
}
