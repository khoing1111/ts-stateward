// Probe: `nest3-responses.ts` (NestJS 12.5.1, class-transformer 0.5.1).
// `select: false` is TypeORM's (documented: the column is not loaded unless a query selects it); not probed.
import { Exclude } from "class-transformer";
import { Column, Repository } from "typeorm";

export class User {
  id = 1;

  @Exclude()
  password = "secret";
}

export class Account {
  id = 1;

  @Column({ select: false })
  token = "t";
}

declare const accounts: Repository<Account>;

export class AccountsService {
  withToken(): Promise<Account> {
    return accounts.createQueryBuilder("account").addSelect("account.token").getOneOrFail();
  }
}
