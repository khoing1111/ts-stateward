import { Repository } from "typeorm";
import { Order, User } from "./user.js";

// Probe (TypeORM 0.3.17, PostgreSQL 16): a many-to-one join with `.limit(3)` returned 3 orders.
export function latestOrders(orders: Repository<Order>) {
  return orders
    .createQueryBuilder("order")
    .leftJoinAndSelect("order.user", "user")
    .orderBy("order.id")
    .limit(3)
    .getMany();
}

export function firstUsers(users: Repository<User>) {
  return users
    .createQueryBuilder("user")
    .leftJoinAndSelect("user.orders", "order")
    .orderBy("user.id")
    .take(10)
    .skip(20)
    .getMany();
}

export function withProfile(users: Repository<User>) {
  return users
    .createQueryBuilder("user")
    .leftJoinAndSelect("user.profile", "profile")
    .orderBy("user.id")
    .limit(10)
    .getMany();
}

export function plain(users: Repository<User>) {
  return users.createQueryBuilder("user").orderBy("user.id").limit(10).getMany();
}

// Raw rows: the limit counts the rows it returns.
export function rawRows(users: Repository<User>) {
  return users
    .createQueryBuilder("user")
    .leftJoin("user.orders", "order")
    .select(["user.id", "order.id"])
    .orderBy("user.id")
    .limit(10)
    .getRawMany();
}

// Columns chosen by the caller, and no join.
export function chosen(users: Repository<User>, columns: string[]) {
  return users.createQueryBuilder("user").select(columns).orderBy("user.id").limit(10).getMany();
}
