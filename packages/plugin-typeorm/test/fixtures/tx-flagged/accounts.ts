import { DataSource, Repository } from "typeorm";
import { Audit } from "./audit.js";
import { AuditLog } from "./audit-log.js";
import { appDataSource } from "./data-source.js";

export class AccountsService {
  constructor(
    private readonly ds: DataSource,
    private readonly audits: Repository<Audit>,
    private readonly log: AuditLog,
  ) {}

  async close() {
    await this.ds.transaction(async (em) => {
      await em.save(Audit, { msg: "via em" });
      await this.audits.save({ msg: "via global repository" });
      await this.ds.manager.save(Audit, { msg: "via ds.manager" });
      await this.ds.query(`insert into audit(msg) values ('via ds.query')`);
      await this.ds.getRepository(Audit).count();
      await this.ds.query("select count(*) from audit");
      await this.audits.createQueryBuilder("a").where("a.msg = :m", { m: "x" }).getMany();
      await this.audits.createQueryBuilder().insert().values({ msg: "via a builder" }).execute();
      await this.log.record("through a service");
      await this.log.recordWith(this.ds.manager, "a global manager passed in");
    });
  }

  async withRunner() {
    const queryRunner = this.ds.createQueryRunner();
    await queryRunner.startTransaction();
    try {
      await queryRunner.manager.save(Audit, { msg: "via the runner" });
      await appDataSource.manager.save(Audit, { msg: "via a module-level data source" });
      await queryRunner.commitTransaction();
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
