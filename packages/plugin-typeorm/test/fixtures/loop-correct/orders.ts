import { In, Repository } from "typeorm";
import { Order, User } from "./user.js";

export class OrdersService {
  constructor(
    private readonly users: Repository<User>,
    private readonly orders: Repository<Order>,
  ) {}

  async batched() {
    const users = await this.users.find();
    return this.orders.findBy({ userId: In(users.map((user) => user.id)) });
  }

  // Each user's order is a write of its own.
  async writes() {
    const users = await this.users.find();
    for (const user of users) await this.orders.save({ userId: user.id, status: "new" });
  }

  async literals() {
    for (const id of [1, 2, 3]) await this.orders.findBy({ userId: id });
  }

  async fromCaller(users: User[]) {
    for (const user of users) await this.orders.findBy({ userId: user.id });
  }

  async throughHelper() {
    const users = await this.users.find();
    for (const user of users) await this.ordersOf(user);
  }

  ordersOf(user: User) {
    return this.orders.findBy({ userId: user.id });
  }

  async sameQuery() {
    const users = await this.users.find();
    for (const user of users) {
      if (user.id > 0) await this.orders.count();
    }
  }
}
