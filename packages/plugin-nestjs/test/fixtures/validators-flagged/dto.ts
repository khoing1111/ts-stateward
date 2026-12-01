// Each claim relied on was probed by running a Nest app (`slice2.ts`, NestJS 12.5.1,
// class-validator 0.14.4, class-transformer 0.5.1, @nestjs/mapped-types 12.0.1); the probe's
// case is named next to each property.
import { IntersectionType, PickType, PartialType } from "@nestjs/mapped-types";
import { Type } from "class-transformer";
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  ValidateNested,
} from "class-validator";
import { IsSlug, IsTenantId } from "./validators.js";

const AISLES: readonly string[] = ["north", "south"];

export enum Role {
  Admin = "admin",
  User = "user",
}

export enum Level {
  Low,
  High,
}

export class Address {
  @IsString()
  city!: string;
}

export class CreateProfileDto {
  // P10: `{ status: "other" }` → 201.
  @IsString()
  status!: "draft" | "paid";

  // P8: no validator, under `whitelist` → removed (`undefined`).
  role!: Role;

  // P2b: without `@Type`, `{ address: { city: 5 } }` → 201, `address` is `{}`.
  @ValidateNested()
  address!: Address;

  // P2: `{}` → 201 (`undefined`), `{ billing: [] }` → 201; `null` → 400.
  @ValidateNested()
  @Type(() => Address)
  billing!: Address;

  // P3: `{ level: "A" }` → 201, the handler gets the string.
  @IsEnum(Level)
  level!: Level;

  // P1: `{ nickname: null }` and `{}` → 201.
  @IsOptional()
  @IsString()
  nickname!: string;

  @IsString()
  code!: string | number;

  // With `transform`, `@Type(() => Date)` converts the value; with no `@IsDate()`, an invalid date
  // passes validation.
  @IsOptional()
  @Type(() => Date)
  sentAt?: Date;

  // Written over several lines: messages show it as one, `AISLES.filter(…).map(…)`.
  @IsIn(
    AISLES.filter((aisle) => aisle.length > 0)
      .map((aisle) => aisle.trim())
      .slice(0),
  )
  aisle!: string;

  // `@IsNotEmpty()` rejects `""`, `null` and `undefined` (class-validator README).
  @IsNotEmpty()
  @IsIn(["", "top"])
  shelf!: "" | "top";

  // P12: `@IsSlug()` validates with its constraint's `validate`, which states `value is string`.
  @IsSlug()
  count!: number;

  @IsTenantId()
  tenant!: string;

  // slice2d.ts: `each: true` validates a single value too: `{ tags: "a" }` → 201.
  @IsString({ each: true })
  tags!: string[];

  // slice2b.ts: with `transform` and no implicit conversion, `?active=false` → `true`.
  @Type(() => Boolean)
  @IsBoolean()
  active!: boolean;
}

// P5: `PartialType` adds `@IsOptional()`: `{ name: null }` → 201.
export class CreateNameDto {
  @IsString()
  name!: string;

  @IsString()
  email!: string;
}

export class UpdateNameDto extends PartialType(CreateNameDto) {}

// P6: a subclass runs its base class's validators.
export class SortDto {
  @IsString()
  sort!: "asc" | "desc";
}

export class ListProfilesDto extends SortDto {
  @IsString()
  q!: string;
}

// P7: `IntersectionType` and `PickType` copy the validators of the properties they keep.
export class KindsDto {
  @IsString()
  kind!: "a" | "b";

  @IsString()
  label!: string;
}

function keptKeys(): (keyof KindsDto)[] {
  return ["kind"];
}

export class KindPickedDto extends IntersectionType(PickType(KindsDto, ["kind"] as const), SortDto) {}

// Keys from a function call: which properties are kept is not read.
export class KindUnreadDto extends PickType(KindsDto, keptKeys()) {}
