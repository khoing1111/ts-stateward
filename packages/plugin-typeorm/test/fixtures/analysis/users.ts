import { Repository, SelectQueryBuilder } from "typeorm";
import { User } from "./user.js";

export function withPassword(users: Repository<User>, id: number) {
  return users.findOne({ where: { id }, select: { id: true, password: true } });
}

export function built(users: Repository<User>) {
  return users.createQueryBuilder("user").addSelect("user.password").getMany();
}

export function plain(users: Repository<User>, id: number) {
  return users.findOneBy({ id });
}

export function options(users: Repository<User>, given: { where: { id: number } }) {
  return users.findOne(given);
}

export function remove(users: Repository<User>, id: number) {
  return users.delete(id);
}

// The selection is added in a later statement of the same builder.
export function later(users: Repository<User>) {
  const qb = users.createQueryBuilder("user");
  qb.addSelect("user.password", "password");
  return qb.getOne();
}

// A builder made in another function: what it selects is not read.
export function given(qb: SelectQueryBuilder<User>) {
  return qb.getMany();
}
