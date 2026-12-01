import { DataSource, Repository } from "typeorm";
import { Account, Article, Order } from "./account.js";

// Probe (research ts-0009 4.4, TypeORM 0.3.17, PostgreSQL 16): with
// `lock: { mode: "pessimistic_write" }` in a transaction, 10 + 5 ended at 15; `increment` sends one
// `UPDATE … SET "n" = "n" + 1`.
export class AccountsService {
  constructor(
    private readonly accounts: Repository<Account>,
    private readonly articles: Repository<Article>,
    private readonly orders: Repository<Order>,
    private readonly ds: DataSource,
  ) {}

  deposit(id: number, amount: number) {
    return this.ds.transaction(async (manager) => {
      const account = await manager.findOneOrFail(Account, {
        where: { id },
        lock: { mode: "pessimistic_write" },
      });
      account.balance += amount;
      return manager.save(account);
    });
  }

  withdraw(id: number, amount: number) {
    return this.ds.transaction(async (manager) => {
      const account = await manager
        .getRepository(Account)
        .createQueryBuilder("account")
        .setLock("pessimistic_write")
        .where("account.id = :id", { id })
        .getOneOrFail();
      account.balance -= amount;
      return manager.save(account);
    });
  }

  increment(id: number, amount: number) {
    return this.accounts.increment({ id }, "balance", amount);
  }

  async rename(id: number, name: string) {
    const account = await this.accounts.findOneByOrFail({ id });
    account.name = name;
    account.balance = account.balance;
    return this.accounts.save(account);
  }

  async preview(id: number, amount: number) {
    const account = await this.accounts.findOneByOrFail({ id });
    account.balance += amount;
    return account;
  }

  async view(id: number) {
    const article = await this.articles.findOneByOrFail({ id });
    article.viewCount += 1;
    return this.articles.save(article);
  }

  // The optimistic lock compares the version at the load only, so a concurrent save still
  // overwrites: `typeorm/write-ignores-version-column` reports this save, one cause, one finding.
  async addToTotal(id: number, version: number) {
    const order = await this.orders.findOneOrFail({
      where: { id },
      lock: { mode: "optimistic", version },
    });
    order.total += 10;
    return this.orders.save(order);
  }

  // `typeorm/write-ignores-version-column` reports this save; one cause gives one finding.
  async addUnchecked(id: number) {
    const order = await this.orders.findOneByOrFail({ id });
    order.total += 10;
    return this.orders.save(order);
  }
}

// Probe (research ts-0009 4.4): under Repeatable Read the second writer failed with 40001.
export function serializable(ds: DataSource, id: number, amount: number) {
  return ds.transaction("SERIALIZABLE", async (manager) => {
    const account = await manager.findOneByOrFail(Account, { id });
    account.balance += amount;
    return manager.save(account);
  });
}

