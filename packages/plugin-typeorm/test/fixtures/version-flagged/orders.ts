import { DataSource, EntityManager, Repository } from "typeorm";
import { Order } from "./order.js";
import type { OrderDto, StatusDto } from "./order.js";

// Probe (TypeORM 0.3.17 and 1.1.3, PostgreSQL 16): two copies loaded at version 1; the second,
// stale `save` sent `UPDATE … WHERE "id" = $4` with no version, overwrote the first change and set
// the version back to 1.
export class OrdersService {
  constructor(
    private readonly orders: Repository<Order>,
    private readonly ds: DataSource,
  ) {}

  async markPaid(id: number) {
    const order = await this.orders.findOneByOrFail({ id });
    order.status = "paid";
    return this.orders.save(order);
  }

  async addToTotal(id: number) {
    const order = await this.orders.findOne({ where: { id } });
    if (order === null) return null;
    order.total += 10;
    return this.orders.save(order);
  }

  async applyStatus(id: number, dto: StatusDto) {
    const order = await this.orders.findOneByOrFail({ id });
    this.orders.merge(order, dto);
    return this.orders.save(order);
  }

  async applyOrder(id: number, dto: OrderDto) {
    const order = await this.orders.findOneByOrFail({ id });
    Object.assign(order, dto);
    return this.orders.save(order);
  }

  async preloaded(id: number, dto: OrderDto) {
    const order = await this.orders.preload({ id, ...dto });
    if (order === undefined) return null;
    return this.orders.save(order);
  }

  async viaBuilder(id: number) {
    const order = await this.orders
      .createQueryBuilder("order")
      .where("order.id = :id", { id })
      .getOneOrFail();
    order.status = "shipped";
    return this.ds.manager.save(Order, order);
  }

  rename(id: number, status: string) {
    return this.orders.update(id, { status });
  }

  renameWhere(id: number, status: string) {
    return this.orders.update({ id }, { status });
  }

  cancel(id: number) {
    return this.orders
      .createQueryBuilder()
      .update(Order)
      .set({ status: "cancelled" })
      .where("id = :id", { id })
      .execute();
  }
}

export async function closeOrder(manager: EntityManager, id: number) {
  const order = await manager.findOneByOrFail(Order, { id });
  order.status = "closed";
  await manager.save(order);
  return manager.update(Order, { id }, { status: "archived" });
}

// Probe (TypeORM 0.3.17 and 1.1.3, PostgreSQL 16, 2026-11-21): two requests
// loaded the row with `lock: { mode: "optimistic", version: 1 }`; both loads passed, both saves
// ran, and the second overwrote the first. The optimistic lock compares the version at the load only.
export async function markPaid(orders: Repository<Order>, id: number, version: number) {
  const order = await orders.findOneOrFail({
    where: { id },
    lock: { mode: "optimistic", version },
  });
  order.status = "paid";
  return orders.save(order);
}
