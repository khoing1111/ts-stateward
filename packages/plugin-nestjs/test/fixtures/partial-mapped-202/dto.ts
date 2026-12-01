// NestJS 12, whose docs state that `PartialType` skips `null` and describe `skipNullProperties`:
// the fix offers the option, whatever the version of `@nestjs/mapped-types`.
import { PartialType } from "@nestjs/mapped-types";
import { IsString } from "class-validator";

export class CreateNameDto {
  @IsString()
  name!: string;
}

export class UpdateNameDto extends PartialType(CreateNameDto) {}
