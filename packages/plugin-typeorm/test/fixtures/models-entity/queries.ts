import { Repository } from "typeorm";
import { Account, AccountRepository, BaseRepository } from "./account.js";
import type { Shape } from "./account.js";

// The entity comes from the type argument's symbol, so the fix names `Account`'s key, `uuid`.
export function custom(accounts: AccountRepository) {
  return accounts.find({ take: 20 });
}

export function generic(accounts: BaseRepository<Account>) {
  return accounts.find({ take: 20, order: { name: "ASC" } });
}

// The key of an interface is not read: the fix names none, and the order is not checked.
export function shape(shapes: Repository<Shape>) {
  return shapes.find({ take: 20 });
}

export function shapeOrder(shapes: Repository<Shape>) {
  return shapes.find({ take: 20, order: { name: "ASC" } });
}
