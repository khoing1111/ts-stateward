import { EntityManager, FindOptionsWhere, Repository } from "typeorm";
import { Account } from "./account.js";

export class AccountsService {
  constructor(private readonly accounts: Repository<Account>) {}

  byTenant(maybe: { tenant?: string }) {
    return this.accounts.find({ where: { tenantId: maybe.tenant } });
  }

  byExternalId(orgId?: string) {
    return this.accounts.findOneBy({ externalId: orgId });
  }

  first() {
    return this.accounts.findOne({ where: { externalId: undefined } });
  }

  // Probe (0.3.17, PostgreSQL 16): `{ tenantId: undefined, name: "b" }` ran `WHERE name = $1`,
  // the rows of every tenant.
  countOpen(tenantId: string | null) {
    return this.accounts.count({ where: { tenantId, externalId: "open" } });
  }

  // In an array, the same holds inside each object that keeps another condition.
  byExternal(other: string | undefined) {
    return this.accounts.findBy([{ tenantId: other, externalId: "a" }, { externalId: "b" }]);
  }

  ofOwner(ownerId: number | undefined) {
    return this.accounts.findAndCount({ where: { owner: { id: ownerId } } });
  }

  anyFor(tenantId?: string) {
    return this.accounts.exist({ where: { tenantId } });
  }

  // A `where` held in a `const` of the same name is read as written there.
  held(externalId?: string) {
    const where = { externalId };
    return this.accounts.find({ where });
  }

  // Probe (0.3.17 and 1.1.3, PostgreSQL 16): `find({ where: conditions })` with an empty array
  // ran with no condition of its own and returned every row; `findOneBy` returned the first row.
  anyOf(conditions: FindOptionsWhere<Account>[]) {
    return this.accounts.find({ where: conditions });
  }
}

export function viaManager(manager: EntityManager, tenantId: string | null) {
  return manager.findBy(Account, { tenantId });
}

export function firstOf(manager: EntityManager, conditions: Array<FindOptionsWhere<Account>>) {
  return manager.findOneBy(Account, conditions);
}
