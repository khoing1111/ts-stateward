import { EntityManager, Repository } from "typeorm";
import { User } from "./user.js";

// Probe (TypeORM 0.3.17, PostgreSQL 16, `@Unique(["tenantId", "email"])`): `upsert(…, ["email"])`
// and a target with an extra column failed with 42P10; `orUpdate(…, ["tenantId", "email"])` failed
// with 42703 "column "tenantId" does not exist".
export function byEmail(users: Repository<User>, email: string) {
  return users.upsert({ email, tenantId: "t", balance: 1 }, ["email"]);
}

export function extraColumn(users: Repository<User>, email: string) {
  return users.upsert(
    { email, tenantId: "t", balance: 1 },
    { conflictPaths: ["tenantId", "email", "balance"] },
  );
}

export function byOrg(manager: EntityManager, orgId: number) {
  return manager.upsert(User, { orgId, email: "a@b", tenantId: "t" }, ["orgId"]);
}

export function propertyNames(users: Repository<User>) {
  return users
    .createQueryBuilder()
    .insert()
    .into(User)
    .values({ email: "a@b", tenantId: "t" })
    .orUpdate(["balance"], ["tenantId", "email"])
    .execute();
}

export function emailOnly(users: Repository<User>) {
  return users
    .createQueryBuilder()
    .insert()
    .into(User)
    .values({ email: "a@b", tenantId: "t" })
    .orUpdate(["balance"], ["email"])
    .execute();
}
