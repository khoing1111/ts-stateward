import { MongoEntityManager, MongoRepository } from "typeorm";
import { User } from "./user.js";

// MongoDB code: a MongoDB repository inherits `save` and `find` from `Repository`, and runs no
// SQL. No SQL rule reads it.
export class UsersService {
  constructor(
    private readonly users: MongoRepository<User>,
    private readonly manager: MongoEntityManager,
  ) {}

  byOrg(orgId?: string) {
    return this.users.find({ where: { orgId } });
  }

  async deposit(id: string, amount: number) {
    const user = await this.users.findOneByOrFail({ id });
    user.balance += amount;
    return this.users.save(user);
  }

  page() {
    return this.manager.find(User, { take: 20 });
  }
}
