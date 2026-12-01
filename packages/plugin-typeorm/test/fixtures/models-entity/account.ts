import { Column, Entity, PrimaryColumn, Repository } from "typeorm";

@Entity({ name: "account" })
export class Account {
  @PrimaryColumn({ name: "uuid", type: "uuid" })
  uuid!: string;

  @Column({ name: "name", type: "text" })
  name!: string;
}

/** A custom repository: its type prints `AccountRepository`, its entity is the type argument. */
export class AccountRepository extends Repository<Account> {}

/** A generic base repository, given the entity where it is used. */
export class BaseRepository<T extends object> extends Repository<T> {}

/** An entity type that is not a class: its columns are not read. */
export interface Shape {
  id: number;
  name: string;
}
