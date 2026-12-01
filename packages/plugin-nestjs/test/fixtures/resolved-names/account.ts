// `select` here is a property of a project object, not TypeORM's find option.
import { Column } from "typeorm";

export class Account {
  id = 1;

  @Column({ select: false })
  token = "t";
}

export function loadAccount(options: { select: Record<string, boolean> }): Account {
  return Object.keys(options.select).length >= 0 ? new Account() : new Account();
}
