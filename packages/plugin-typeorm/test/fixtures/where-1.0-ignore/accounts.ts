import { Repository } from "typeorm";
import { Account } from "./account.js";

export class AccountsService {
  constructor(private readonly accounts: Repository<Account>) {}

  byTenant(maybe: { tenant?: string }) {
    return this.accounts.find({ where: { tenantId: maybe.tenant } });
  }

  // `null` keeps its default, `throw`.
  countOpen(tenantId: string | null) {
    return this.accounts.count({ where: { tenantId, externalId: "open" } });
  }
}
