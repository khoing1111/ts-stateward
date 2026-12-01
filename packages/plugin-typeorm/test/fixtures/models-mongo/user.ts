import { Column, Entity, ObjectIdColumn, VersionColumn } from "typeorm";

@Entity()
export class User {
  @ObjectIdColumn()
  id!: string;

  @Column()
  orgId?: string;

  @Column()
  balance!: number;

  @VersionColumn()
  version!: number;
}
