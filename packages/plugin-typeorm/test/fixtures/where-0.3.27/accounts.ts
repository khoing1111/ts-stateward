import { Repository } from "typeorm";
import { Account } from "./account.js";

export class AccountsService {
  constructor(private readonly accounts: Repository<Account>) {}

  byExternalId(orgId?: string) {
    return this.accounts.findOneBy({ externalId: orgId });
  }

  byTenant(tenantId: string | null) {
    return this.accounts.find({ where: { tenantId } });
  }
}
