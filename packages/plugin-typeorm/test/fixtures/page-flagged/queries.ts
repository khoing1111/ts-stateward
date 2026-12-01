import { EntityManager, getRepository, In, Repository } from "typeorm";
import { Account } from "./account.js";
import { Tag } from "./tag.js";

// PostgreSQL returns rows in no fixed order without ORDER BY (research ts-0009, 6.3), so LIMIT
// and OFFSET pick an unpredictable subset.
export function firstPage(accounts: Repository<Account>) {
  return accounts.find({ take: 20 });
}

export function page(manager: EntityManager, page: number) {
  return manager.findAndCount(Account, { skip: page * 20, take: 20 });
}

export function latest(accounts: Repository<Account>) {
  return accounts.createQueryBuilder("account").limit(10).getMany();
}

export function newest(accounts: Repository<Account>, page: number) {
  return accounts.find({ take: 20, skip: page * 20, order: { createdAt: "DESC" } });
}

export function newestBuilt(accounts: Repository<Account>) {
  return accounts
    .createQueryBuilder("account")
    .orderBy("account.createdAt", "DESC")
    .take(10)
    .getMany();
}

// `name` is unique only with `tenantId`, which the order leaves out.
export function byName(accounts: Repository<Account>) {
  return accounts.find({ take: 20, order: { name: "ASC" } });
}

// nestjs-realworld-example-app src/article/article.service.ts:28-58: an awaited builder from the
// 0.2 global `getRepository`, ordered and paged in later statements of the same function.
export async function feed(limit: number) {
  const qb = await getRepository(Account).createQueryBuilder("account");
  qb.where("1 = 1");
  qb.orderBy("account.createdAt", "DESC");
  qb.limit(limit);
  return qb.getMany();
}

// `In(...)` matches several organizations, so tags with the same name can tie.
export function tagsOf(tags: Repository<Tag>, organizationIds: string[]) {
  return tags.find({ where: { organizationId: In(organizationIds) }, order: { name: "ASC" }, take: 50 });
}

// A value that can be `undefined` fixes nothing: TypeORM leaves the condition out.
export function tagsMaybeOf(tags: Repository<Tag>, organizationId: string | undefined) {
  return tags.find({ where: { organizationId }, order: { name: "ASC" }, take: 50 });
}

// R108 #2, the twins: a branch that leaves `organizationId` out does not fix it, in a `const` or
// in the call.
export function tagsHeldMaybe(tags: Repository<Tag>, organizationId: string, all: boolean) {
  const where = all ? {} : { organizationId };
  return tags.find({ where, order: { name: "ASC" }, take: 50 });
}

export function tagsInlineMaybe(tags: Repository<Tag>, organizationId: string, all: boolean) {
  return tags.find({ where: all ? { name: "x" } : { organizationId }, order: { name: "ASC" }, take: 50 });
}
