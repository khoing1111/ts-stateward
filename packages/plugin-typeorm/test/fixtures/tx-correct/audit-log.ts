import { EntityManager, Repository } from "typeorm";
import { Audit } from "./audit.js";

export class AuditLog {
  constructor(private readonly audits: Repository<Audit>) {}

  // Not called in a transaction: its global repository is fine.
  record(msg: string) {
    return this.audits.save({ msg });
  }

  recordWith(manager: EntityManager, msg: string) {
    return manager.getRepository(Audit).save({ msg });
  }
}
