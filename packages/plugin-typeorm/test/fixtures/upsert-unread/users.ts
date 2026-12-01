import { Repository } from "typeorm";
import { User } from "./user.js";

export function byPaths(users: Repository<User>, paths: string[]) {
  return users.upsert({ email: "a@b", tenantId: "t" }, paths);
}

export function byTarget(users: Repository<User>, target: string[]) {
  return users
    .createQueryBuilder()
    .insert()
    .into(User)
    .values({ email: "a@b" })
    .orUpdate(["balance"], target)
    .execute();
}

export function unknownColumn(users: Repository<User>) {
  return users
    .createQueryBuilder()
    .insert()
    .into(User)
    .values({ email: "a@b" })
    .orUpdate(["balance"], ["tenant", "email"])
    .execute();
}
