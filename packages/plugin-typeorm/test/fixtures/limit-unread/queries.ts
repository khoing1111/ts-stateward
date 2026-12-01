import { Repository, SelectQueryBuilder } from "typeorm";
import { User } from "./user.js";

export function byRelation(users: Repository<User>, relation: string) {
  return users
    .createQueryBuilder("user")
    .leftJoinAndSelect(relation, "joined")
    .orderBy("user.id")
    .limit(10)
    .getMany();
}

export function fromCaller(qb: SelectQueryBuilder<User>) {
  return qb.leftJoinAndSelect("user.orders", "order").limit(10).getMany();
}
