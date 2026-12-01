import { FindOneOptions, FindOptionsRelations, Repository, SelectQueryBuilder } from "typeorm";
import { User } from "./user.js";

export async function fromVariable(
  users: Repository<User>,
  id: number,
  relations: FindOptionsRelations<User>,
) {
  const user = await users.findOneOrFail({ where: { id }, relations });
  return user.orders.length;
}

export async function fromOptions(users: Repository<User>, options: FindOneOptions<User>) {
  const user = await users.findOneOrFail(options);
  return user.orders.length;
}

export function toSummary(user: User) {
  return { name: user.name, orders: user.orders.length };
}

export class UsersService {
  constructor(private readonly users: Repository<User>) {}

  load(id: number) {
    return this.users.findOneByOrFail({ id });
  }

  async summary(id: number) {
    const user = await this.load(id);
    return user.roles.length;
  }
}

export async function spread(users: Repository<User>, id: number, base: FindOneOptions<User>) {
  const user = await users.findOneOrFail({ ...base, where: { id } });
  return user.orders.length;
}

declare function withFilters(qb: SelectQueryBuilder<User>): void;

export async function filtered(users: Repository<User>) {
  const qb = users.createQueryBuilder("user");
  withFilters(qb);
  const all = await qb.getMany();
  return all.map((user) => user.orders.length);
}
