import { IsBoolean, IsInt, IsString } from "class-validator";

export interface CreateUserBody {
  name: string;
  age: number;
}

export type UserAlias = { name: string };

export class Inner {
  @IsString()
  city!: string;
}

export class TenantDto {
  @IsString()
  id!: string;
}

export class PageDto {
  @IsInt()
  page!: number;

  @IsBoolean()
  active!: boolean;
}

export class UploadDto {
  @IsInt()
  width!: number;

  @IsString()
  title!: string;
}
