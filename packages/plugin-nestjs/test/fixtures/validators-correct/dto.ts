// The twins of validators-flagged, each written as the fix says; probes as there
// (`slice2.ts`, `slice2d.ts`).
import { IntersectionType, OmitType, PartialType, PickType } from "@nestjs/mapped-types";
import { Transform, Type } from "class-transformer";
import {
  Allow,
  IsArray,
  IsBoolean,
  IsDate,
  IsEnum,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  ValidateIf,
  ValidateNested,
} from "class-validator";
import { IsName, IsSlug, Label } from "./validators.js";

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
  @IsIn(["draft", "paid"])
  status!: "draft" | "paid";

  @IsEnum(Role)
  role!: Role;

  @ValidateNested()
  @Type(() => Address)
  @IsObject()
  address!: Address;

  // P2: `@IsOptional()` lets `undefined` skip; arrays still pass `@ValidateNested()`, so `@IsObject()`.
  @IsOptional()
  @ValidateNested()
  @Type(() => Address)
  @IsObject()
  billing?: Address | null;

  @IsIn([Level.Low, Level.High])
  level!: Level;

  // P15: skips `undefined` only; `{ nickname: null }` → 400.
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  nickname?: string;

  @IsString()
  code!: string;

  @IsSlug()
  slug!: string;

  @IsName()
  @Label("the name shown")
  name!: string;

  @Allow()
  meta!: unknown;

  // slice2d.ts: without `@IsArray()`, `{ tags: "a" }` → 201.
  @IsArray()
  @IsString({ each: true })
  tags!: string[];

  @Type(() => Date)
  @IsDate()
  createdAt!: Date;

  // slice2b.ts: reads the request's value, so `?active=false` → `false`.
  @Transform(({ value }) => (value === "true" ? true : value === "false" ? false : value))
  @IsBoolean()
  active!: boolean;
}

export class CreateNameDto {
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  email?: string | null;
}

// P5: with `skipNullProperties: false`, `{ name: null }` → 400, `{}` → 201.
export class UpdateNameDto extends PartialType(CreateNameDto, { skipNullProperties: false }) {}

export class SortDto {
  @IsIn(["asc", "desc"])
  sort!: "asc" | "desc";
}

export class ListProfilesDto extends SortDto {
  @IsString()
  q!: string;
}

// P7: `PickType` and `OmitType` copy the validators of the properties they keep, and only those.
export class KindsDto {
  @IsString()
  kind!: "a" | "b";

  @IsString()
  label!: string;
}

export class LabelOnlyDto extends OmitType(KindsDto, ["kind"] as const) {}

export class LabelPickedDto extends IntersectionType(PickType(KindsDto, ["label"] as const), SortDto) {}
