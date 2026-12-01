import { Repository } from "typeorm";
import { User } from "./user.js";

export function byEmail(users: Repository<User>, email: string) {
  return users.upsert({ email, tenantId: "t" }, ["email"]);
}
