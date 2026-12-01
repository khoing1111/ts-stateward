import { EntityManager, In, IsNull, Repository } from "typeorm";
import type { ExternalId } from "@not-built/common";
import { Account } from "./account.js";

export class AccountsService {
  constructor(private readonly accounts: Repository<Account>) {}

  byTenant(maybe: { tenant?: string }) {
    if (maybe.tenant === undefined) throw new Error("tenant is required");
    return this.accounts.find({ where: { tenantId: maybe.tenant } });
  }

  byExternalId(orgId: string) {
    return this.accounts.findOneBy({ externalId: orgId });
  }

  withoutTenant() {
    return this.accounts.findOne({ where: { tenantId: IsNull() } });
  }

  inTenants(tenantId: string, other: string) {
    return this.accounts.count({ where: [{ tenantId }, { tenantId: other }] });
  }

  // Probe (0.3.17, PostgreSQL 16): an array object left with no condition (`{}`, or every value
  // `undefined`) is left out of the `OR`: `[{ tenantId: "t1" }, {}]` ran `WHERE tenant_id = $1`.
  // With every object empty the query fails (`WHERE ()`, a syntax error), so nothing leaks.
  eitherTenant(tenantId: string | null, other?: string) {
    return this.accounts.count({ where: [{ tenantId }, { tenantId: other }, {}] });
  }

  // An array written in the code has its elements: it is never empty.
  inEither(tenantId: string, other: string) {
    const where = [{ tenantId }, { tenantId: other }];
    return this.accounts.findBy(where);
  }

  // Probe: `In([])` ran `WHERE 0=1` and matched nothing.
  ofIds(ids: number[]) {
    return this.accounts.findBy({ id: In(ids) });
  }

  ofOwner(ownerId: number) {
    return this.accounts.findAndCount({ where: { owner: { id: ownerId } } });
  }

  anyFor(tenantId?: string) {
    if (!tenantId) return Promise.resolve(false);
    return this.accounts.exist({ where: { tenantId } });
  }

  // A shorthand option is `take: take`, not a spread (nestjs-realworld-example-app
  // src/article/article.service.ts:102 writes `findOne({slug})` the same way).
  page(tenantId: string, take: number) {
    return this.accounts.find({ where: { tenantId }, take });
  }

  // A `where` held in a `const` of the same name.
  held(tenantId: string) {
    const where = { tenantId };
    return this.accounts.find({ where });
  }

  // vendure packages/core/src/api/resolvers/entity/fulfillment-line-entity.resolver.ts:25: an
  // `ID` from a package that is not built has no type; `stateward/imports` reports the import.
  ofExternal(external: { id: ExternalId }) {
    return this.accounts.findOneBy({ externalId: external.id });
  }

  // A write with such a value compares with NULL and matches nothing: not this rule.
  rename(tenantId?: string) {
    return this.accounts.update({ tenantId }, { externalId: "x" });
  }
}

export function viaManager(manager: EntityManager, tenantId: string) {
  return manager.findBy(Account, { tenantId });
}
