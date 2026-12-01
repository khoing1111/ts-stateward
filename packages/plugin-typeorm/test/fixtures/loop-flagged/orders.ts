import { EntityManager, Repository } from "typeorm";
import { Order, User } from "./user.js";

// Probe (TypeORM 0.3.17, PostgreSQL 16): a loop of `findBy({ userId: user.id })` over 4 users sent
// 5 queries; `findBy({ userId: In(ids) })` sent 1.
export class OrdersService {
  constructor(
    private readonly users: Repository<User>,
    private readonly orders: Repository<Order>,
    private readonly manager: EntityManager,
  ) {}

  async byUser() {
    const users = await this.users.find();
    const result: Order[][] = [];
    for (const user of users) result.push(await this.orders.findBy({ userId: user.id }));
    return result;
  }

  async openOrders() {
    const users = await this.users.findBy({ lastOrderId: 1 });
    users.forEach(async (user) => {
      await this.orders.findOne({ where: { userId: user.id, status: "open" } });
    });
  }

  async counts() {
    const users = await this.users.find();
    return Promise.all(users.map((user) => this.orders.countBy({ userId: user.id })));
  }

  async lastOrders() {
    const users = await this.users.find();
    return users.map(async (user) => await this.manager.findOneBy(Order, { id: user.lastOrderId }));
  }

  async byIndex() {
    const users = await this.users.find();
    for (let i = 0; i < users.length; i++) {
      await this.orders.findBy({ userId: users[i].id });
    }
  }

  async byBuilder() {
    const users = await this.users.createQueryBuilder("user").getMany();
    for (const user of users) {
      await this.orders
        .createQueryBuilder("order")
        .where("order.userId = :userId", { userId: user.id })
        .getMany();
    }
  }

  // Not awaited: each `findBy` starts its query when `map` calls it.
  async notAwaited() {
    const users = await this.users.find();
    return users.map((user) => this.orders.findBy({ userId: user.id }));
  }

  async pagedOrders() {
    const users = await this.users.find();
    for (const user of users) {
      await this.orders.find({ where: { userId: user.id }, order: { id: "DESC" }, take: 10 });
    }
  }

  async hasOrders() {
    const users = await this.users.find();
    for (const user of users) await this.orders.exist({ where: { userId: user.id } });
  }
}
