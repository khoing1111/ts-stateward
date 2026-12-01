import { FindOptionsWhere, Repository } from "typeorm";
import { Account } from "./account.js";

export class AccountsService {
  constructor(private readonly accounts: Repository<Account>) {}

  byFilter(where: FindOptionsWhere<Account>) {
    return this.accounts.findBy(where);
  }

  spread(base: FindOptionsWhere<Account>, externalId: string) {
    return this.accounts.find({ where: { ...base, externalId } });
  }

  // A tuple with at least one element is never empty, but its values are not read.
  anyOf(conditions: [FindOptionsWhere<Account>, ...FindOptionsWhere<Account>[]]) {
    return this.accounts.find({ where: conditions });
  }

  loose(raw: string) {
    const tenantId = JSON.parse(raw);
    return this.accounts.findOneBy({ tenantId });
  }
}
