import { DataSource, EntityManager, Repository } from "typeorm";
import { Audit } from "./audit.js";

type Writer = { write(msg: string): Promise<unknown> };

function repositoryFor(): Repository<Audit> {
  throw new Error("a factory the pack does not follow");
}

export class AccountsService {
  constructor(
    private readonly ds: DataSource,
    private readonly writer: Writer,
  ) {}

  async close(work: (manager: EntityManager) => Promise<void>) {
    await this.ds.transaction(async () => {
      const audits = repositoryFor();
      await audits.save({ msg: "from a factory" });
      await this.writer.write("through an interface");
    });
    await this.ds.transaction(work);
  }
}

// Queries whose access is not read: SQL passed in, and a query builder kept in a variable.
export class ArchiveService {
  constructor(
    private readonly ds: DataSource,
    private readonly audits: Repository<Audit>,
  ) {}

  async archive(sql: string) {
    await this.ds.transaction(async () => {
      await this.ds.query(sql);
      const builder = this.audits.createQueryBuilder("audit");
      await builder.getMany();
    });
  }
}
