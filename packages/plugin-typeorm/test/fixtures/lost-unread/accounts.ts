import { DataSource, FindOptionsWhere } from "typeorm";
import { Account } from "./account.js";

type Lock = { mode: "pessimistic_write" } | { mode: "pessimistic_read" };

export function deposit(ds: DataSource, where: FindOptionsWhere<Account>, lock: Lock) {
  return ds.transaction(async (manager) => {
    const account = await manager.findOneOrFail(Account, { where, lock });
    account.balance += 1;
    return manager.save(account);
  });
}
