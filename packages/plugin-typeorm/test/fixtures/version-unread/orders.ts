import { FindOptionsWhere, Repository } from "typeorm";
import { Order } from "./order.js";

export class OrdersService {
  constructor(private readonly orders: Repository<Order>) {}

  // An entity from the caller: its version is not known.
  store(order: Order) {
    return this.orders.save(order);
  }

  async apply(id: number, change: (order: Order) => void) {
    const order = await this.orders.findOneByOrFail({ id });
    change(order);
    return this.orders.save(order);
  }

  async edit(id: number) {
    const order = await this.orders.findOneByOrFail({ id });
    adjust(order);
    return this.orders.save(order);
  }

  rename(criteria: FindOptionsWhere<Order>, status: string) {
    return this.orders.update(criteria, { status });
  }

  cancel(condition: string) {
    return this.orders
      .createQueryBuilder()
      .update(Order)
      .set({ status: "cancelled" })
      .where(condition)
      .execute();
  }
}

function adjust(order: Order): void {
  order.total = 0;
}
