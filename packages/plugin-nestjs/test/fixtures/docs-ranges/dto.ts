// NestJS 11: its docs say `PartialType` makes the properties optional, not whether `null` passes.
// class-validator 0.8.0: a version whose README stateward has not read.
import { PartialType } from "@nestjs/mapped-types";
import { IsString } from "class-validator";

export class CreateNameDto {
  @IsString()
  name!: string;
}

export class UpdateNameDto extends PartialType(CreateNameDto) {}
