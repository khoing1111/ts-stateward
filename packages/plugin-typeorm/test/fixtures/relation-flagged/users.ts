import { EntityManager, Repository } from "typeorm";
import { User } from "./user.js";

// Probe (TypeORM 0.3.17, PostgreSQL 16): after `findOneBy({ id })`, `user.orders` was
// `undefined`; the eager `profile` was loaded by `find*` and not by `loadEagerRelations: false` or a
// query builder's `getOne()`.
export async function orderCount(users: Repository<User>, id: number) {
  const user = await users.findOneByOrFail({ id });
  return user.orders.length;
}

export async function withProfileOnly(users: Repository<User>, id: number) {
  const user = await users.findOne({ where: { id }, relations: ["profile"] });
  if (user === null) return 0;
  return user.orders.length + user.orders.length;
}

export async function allOrders(users: Repository<User>) {
  const all = await users.find();
  const counts: number[] = [];
  for (const user of all) counts.push(user.orders.length);
  return counts;
}

export async function profileByBuilder(users: Repository<User>, id: number) {
  const user = await users
    .createQueryBuilder("user")
    .where("user.id = :id", { id })
    .getOneOrFail();
  return user.profile.bio;
}

export async function noEager(users: Repository<User>, id: number) {
  const user = await users.findOneOrFail({ where: { id }, loadEagerRelations: false });
  return user.profile.bio;
}

export async function rolesOf(manager: EntityManager, id: number) {
  const user = await manager.findOneByOrFail(User, { id });
  return user.roles;
}

export async function roleCounts(users: Repository<User>) {
  const all = await users.findBy({ name: "admin" });
  return all.map((user) => user.roles.length);
}

// `?.` guards `user`, not `orders`.
export async function maybeUser(users: Repository<User>, id: number) {
  const user = await users.findOneBy({ id });
  return user?.orders.length;
}
