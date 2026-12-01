import { DataSource, Repository } from "typeorm";
import { Audit } from "./audit.js";
import { AuditLog } from "./audit-log.js";

export class AccountsService {
  constructor(
    private readonly ds: DataSource,
    private readonly audits: Repository<Audit>,
    private readonly log: AuditLog,
  ) {}

  async close() {
    await this.ds.transaction(async (em) => {
      const audits = em.getRepository(Audit);
      await em.save(Audit, { msg: "via em" });
      await audits.save({ msg: "via the transaction's repository" });
      await em.withRepository(this.audits).save({ msg: "via withRepository" });
      await em.query(`insert into audit(msg) values ('via em.query')`);
      await this.log.recordWith(em, "the manager passed in");
    });
    // After the transaction: the global repository is fine here.
    await this.audits.count();
    await this.log.record("after the transaction");
  }

  async withRunner() {
    const queryRunner = this.ds.createQueryRunner();
    await queryRunner.startTransaction();
    try {
      await queryRunner.manager.save(Audit, { msg: "via the runner" });
      await queryRunner.commitTransaction();
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
    await this.audits.count();
  }
}
