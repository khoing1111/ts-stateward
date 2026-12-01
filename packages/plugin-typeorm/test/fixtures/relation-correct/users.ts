import { Repository } from "typeorm";
import { Order, User } from "./user.js";

export async function orderCount(users: Repository<User>, id: number) {
  const user = await users.findOneOrFail({ where: { id }, relations: { orders: true } });
  return user.orders.length;
}

export async function listed(users: Repository<User>, id: number) {
  const user = await users.findOneOrFail({ where: { id }, relations: ["orders", "roles.users"] });
  return user.orders.length + user.roles.length;
}

export async function joined(users: Repository<User>, id: number) {
  const user = await users.findOneOrFail({
    where: { id },
    join: { alias: "user", leftJoinAndSelect: { order: "user.orders" } },
  });
  return user.orders.length;
}

export async function builder(users: Repository<User>, id: number) {
  const user = await users
    .createQueryBuilder("user")
    .leftJoinAndSelect("user.orders", "order")
    .leftJoin("user.roles", "role")
    .addSelect("role")
    .where("user.id = :id", { id })
    .getOneOrFail();
  return user.orders.length + user.roles.length;
}

// Probe (TypeORM 0.3.17, PostgreSQL 16): `findOneBy` loaded the eager relation.
export async function eager(users: Repository<User>, id: number) {
  const user = await users.findOneByOrFail({ id });
  return user.profile.bio;
}

export async function lazyAndOptional(users: Repository<User>, id: number) {
  const user = await users.findOneByOrFail({ id });
  const invoices = await user.invoices;
  return invoices.length + (user.notes?.length ?? 0);
}

export async function handled(users: Repository<User>, id: number) {
  const user = await users.findOneByOrFail({ id });
  return user.orders?.length ?? 0;
}

export async function assigned(users: Repository<User>, orders: Repository<Order>, id: number) {
  const user = await users.findOneByOrFail({ id });
  user.orders = await orders.findBy({ id });
  return user.orders.length;
}

export function created(users: Repository<User>) {
  const user = users.create({ name: "new" });
  user.orders = [];
  return user.orders;
}

export async function mapped(users: Repository<User>, id: number) {
  const user = await users
    .createQueryBuilder("user")
    .leftJoinAndMapMany("user.orders", "user.orders", "order")
    .where("user.id = :id", { id })
    .getOneOrFail();
  return user.orders.length;
}

export async function ids(users: Repository<User>, id: number) {
  const user = await users.findOneOrFail({ where: { id }, loadRelationIds: true });
  return user.roles.length;
}

export async function allIds(users: Repository<User>, id: number) {
  const user = await users
    .createQueryBuilder("user")
    .loadAllRelationIds()
    .where("user.id = :id", { id })
    .getOneOrFail();
  return user.roles.length;
}

export async function maybe(users: Repository<User>, id: number) {
  const user = await users.findOneBy({ id });
  return user?.orders?.length;
}
