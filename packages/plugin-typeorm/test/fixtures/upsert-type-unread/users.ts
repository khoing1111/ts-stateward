import { Column, DataSource, Entity, PrimaryGeneratedColumn, Repository } from "typeorm";
import type { DataSourceOptions } from "typeorm";

@Entity()
export class User {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "text" })
  email!: string;
}

declare const base: DataSourceOptions;

// The driver comes from options that are not read: which database rejects the upsert is not known.
export const ds = new DataSource({ ...base, entities: [User] });

export function save(users: Repository<User>, email: string) {
  return users.upsert({ email }, ["email"]);
}
