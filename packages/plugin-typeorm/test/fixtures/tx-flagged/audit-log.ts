import { EntityManager, Repository } from "typeorm";
import { Audit } from "./audit.js";

export class AuditLog {
  constructor(private readonly audits: Repository<Audit>) {}

  record(msg: string) {
    return this.audits.save({ msg });
  }

  recordWith(manager: EntityManager, msg: string) {
    return manager.save(Audit, { msg });
  }
}
