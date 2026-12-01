// Probe: `nest3-responses.ts` (NestJS 12.5.1, class-transformer 0.5.1).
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
  find(id: number): Promise<Account> {
    return accounts.findOneByOrFail({ id });
  }
}
