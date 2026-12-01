import { FindManyOptions, Repository, SelectQueryBuilder } from "typeorm";
import { Account } from "./account.js";

export function withOptions(accounts: Repository<Account>, options: FindManyOptions<Account>) {
  return accounts.find(options);
}

function paginate(qb: SelectQueryBuilder<Account>, page: number) {
  return qb.skip(page * 20).take(20).getMany();
}

export function passed(accounts: Repository<Account>, page: number) {
  const qb = accounts.createQueryBuilder("account").limit(100);
  return paginate(qb, page);
}

export function sorted(accounts: Repository<Account>, column: string) {
  return accounts.createQueryBuilder("account").orderBy(column).take(20).getMany();
}
