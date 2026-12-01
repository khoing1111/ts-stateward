import { DataSource, Repository } from "typeorm";
import { Account, Article } from "./account.js";

// Probe (research ts-0009 4.4, TypeORM 0.3.17, PostgreSQL 16): two requests each read `n = 0` and
// saved `n + 10` and `n + 5`; the row ended at 5. With a `pessimistic_write` lock it ended at 15.
export class AccountsService {
  constructor(
    private readonly accounts: Repository<Account>,
    private readonly articles: Repository<Article>,
    private readonly ds: DataSource,
  ) {}

  async deposit(id: number, amount: number) {
    const account = await this.accounts.findOneByOrFail({ id });
    account.balance += amount;
    return this.accounts.save(account);
  }

  async withdraw(id: number, amount: number) {
    const account = await this.accounts.findOne({ where: { id } });
    if (account === null) return null;
    account.balance = account.balance - amount;
    return this.accounts.save(account);
  }

  async visit(id: number) {
    const account = await this.accounts.findOneByOrFail({ id });
    account.visits++;
    account.tags = [...account.tags, "visited"];
    return this.accounts.save(account);
  }

  async tag(id: number, tag: string) {
    const account = await this.accounts
      .createQueryBuilder("account")
      .where("account.id = :id", { id })
      .getOneOrFail();
    account.tags.push(tag);
    return this.ds.manager.save(Account, account);
  }

  async interest(rate: number) {
    const all = await this.accounts.find();
    for (const account of all) account.balance *= rate;
    return this.accounts.save(all);
  }

  // `viewCount` may lose a count on purpose; `likes` is not declared.
  async like(id: number) {
    const article = await this.articles.findOneByOrFail({ id });
    article.viewCount += 1;
    article.likes += 1;
    return this.articles.save(article);
  }
}

// Read Committed, PostgreSQL's default: the update can be lost.
export function readCommitted(ds: DataSource, id: number, amount: number) {
  return ds.transaction("READ COMMITTED", async (manager) => {
    const account = await manager.findOneByOrFail(Account, { id });
    account.balance += amount;
    return manager.save(account);
  });
}
