import { DataSource } from "typeorm";
import { Account } from "./account.js";

// Review of 0039 (scratch p5): `FOR KEY SHARE` keeps only the key from changing; another request
// can still update the row, so the update can be lost.
export function keyShare(ds: DataSource, id: number, amount: number) {
  return ds.transaction(async (manager) => {
    const account = await manager.findOneOrFail(Account, {
      where: { id },
      lock: { mode: "for_key_share" },
    });
    account.balance += amount;
    return manager.save(account);
  });
}
