// NestJS 6: the docs stateward cites start at NestJS 7, so whether a TypeORM decorator validates
// is not assumed.
import { IsString } from "class-validator";
import { Column } from "typeorm";

export class ShelfDto {
  @Column()
  @IsString()
  label!: string;
}
