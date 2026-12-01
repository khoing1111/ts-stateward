import { Column, Entity, PrimaryGeneratedColumn, Repository } from "typeorm";
import { Account } from "./account.js";
import { Tag } from "./tag.js";

abstract class Base {
  @PrimaryGeneratedColumn("uuid")
  key!: string;
}

@Entity({ name: "note" })
export class Note extends Base {
  @Column({ name: "body", type: "text" })
  body!: string;
}

export function newest(accounts: Repository<Account>, page: number) {
  return accounts.find({ take: 20, skip: page * 20, order: { createdAt: "DESC", id: "DESC" } });
}

export function byEmail(accounts: Repository<Account>) {
  return accounts.findAndCount({ take: 20, order: { email: "ASC" } });
}

export function byTenantName(accounts: Repository<Account>) {
  return accounts.find({ take: 20, order: { tenantId: "ASC", name: "ASC" } });
}

export function everything(accounts: Repository<Account>) {
  return accounts.find({ order: { createdAt: "DESC" } });
}

export function built(accounts: Repository<Account>, page: number) {
  const qb = accounts.createQueryBuilder("account").skip(page * 20).take(20);
  qb.orderBy("account.createdAt", "DESC").addOrderBy("account.id", "DESC");
  return qb.getMany();
}

export function notes(notes: Repository<Note>) {
  return notes.find({ take: 20, order: { key: "ASC" } });
}

// insight-service (batch 1, #2): `where` fixes `organizationId`, so `name` orders one
// organization's tags uniquely.
export function tagPage(tags: Repository<Tag>, organizationId: string, page: number) {
  return tags.findAndCount({
    where: { organizationId },
    order: { name: "ASC" },
    take: 50,
    skip: page * 50,
  });
}

export function defaultTags(tags: Repository<Tag>) {
  return tags.find({ where: { organizationId: "default" }, order: { name: "ASC" }, take: 50 });
}

// insight-service re-test (R108, #2): `where` in a `const`, and a ternary whose branches both fix
// `organizationId`.
export function tagPageHeld(tags: Repository<Tag>, organizationId: string, page: number) {
  const where = { organizationId };
  return tags.find({ where, order: { name: "ASC" }, take: 50, skip: page * 50 });
}

export function tagPageFiltered(tags: Repository<Tag>, organizationId: string, name?: string) {
  const where = name === undefined ? { organizationId } : { organizationId, name };
  return tags.find({ where, order: { name: "ASC" }, take: 50 });
}

export function tagPageInline(tags: Repository<Tag>, organizationId: string, all: boolean) {
  return tags.find({
    where: all ? { organizationId: "default" } : { organizationId },
    order: { name: "ASC" },
    take: 50,
  });
}
