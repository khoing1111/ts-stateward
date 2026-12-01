import { Transform, Type } from "class-transformer";
import { IsBoolean, IsInt, IsString } from "class-validator";

export class CreateUserDto {
  @IsString()
  name!: string;

  @IsInt()
  age!: number;
}

export class Inner {
  @IsString()
  city!: string;
}

export class PageDto {
  @Type(() => Number)
  @IsInt()
  page!: number;

  @Transform(({ value }) => (value === "true" ? true : value === "false" ? false : value))
  @IsBoolean()
  active!: boolean;
}

export class UploadDto {
  @Type(() => Number)
  @IsInt()
  width!: number;

  @IsString()
  title!: string;
}
