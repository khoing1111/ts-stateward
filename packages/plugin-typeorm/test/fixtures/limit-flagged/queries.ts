import { Repository } from "typeorm";
import { Order, User } from "./user.js";

// Probe (TypeORM 0.3.17, PostgreSQL 16; 4 users with 5 orders each):
// `.leftJoinAndSelect("user.orders", "order").limit(10)` returned 2 users, `.take(2)` returned 2
// users with all their orders, and `.offset(5)` skipped one user, not five.
export function firstUsers(users: Repository<User>) {
  return users
    .createQueryBuilder("user")
    .leftJoinAndSelect("user.orders", "order")
    .orderBy("user.id")
    .limit(10)
    .getMany();
}

export function laterUsers(users: Repository<User>) {
  return users
    .createQueryBuilder("user")
    .innerJoinAndSelect("user.orders", "order")
    .orderBy("user.id")
    .offset(20)
    .getMany();
}

export function pageOfUsers(users: Repository<User>, pageSize: number, start: number) {
  return users
    .createQueryBuilder("user")
    .leftJoin("user.orders", "order")
    .addSelect("order")
    .orderBy("user.id")
    .limit(pageSize)
    .offset(start)
    .getMany();
}

export function withRoles(users: Repository<User>) {
  const qb = users.createQueryBuilder("user");
  qb.leftJoinAndSelect("user.roles", "role");
  qb.orderBy("user.id").limit(3);
  return qb.getMany();
}

// A join from a joined alias: `order.items` belongs to `Order`.
export function ordersWithItems(orders: Repository<Order>) {
  return orders
    .createQueryBuilder("order")
    .leftJoinAndSelect("order.user", "user")
    .leftJoinAndSelect("order.items", "item")
    .orderBy("order.id")
    .limit(20)
    .getMany();
}

// Probe (TypeORM 0.3.17, PostgreSQL 16): a `leftJoin` to the orders that selected nothing, with
// `.limit(3)`, returned 1 user.
export function withOrderFilter(users: Repository<User>) {
  return users
    .createQueryBuilder("user")
    .leftJoin("user.orders", "order")
    .where("order.id > 0")
    .orderBy("user.id")
    .limit(3)
    .getMany();
}

export function firstUser(users: Repository<User>) {
  return users
    .createQueryBuilder("user")
    .leftJoinAndSelect("user.orders", "order")
    .orderBy("user.id")
    .limit(1)
    .getOne();
}
