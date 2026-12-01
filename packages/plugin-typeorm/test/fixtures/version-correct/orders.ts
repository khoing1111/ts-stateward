import { DataSource, EntityManager, Repository } from "typeorm";
import { Note, Order } from "./order.js";
import type { OrderDto } from "./order.js";

// Probe (TypeORM 0.3.17 and 1.1.3, PostgreSQL 16): `.andWhere("version = :version", { version: 1 })`
// on a row at version 2 updated 0 rows.
export class OrdersService {
  constructor(
    private readonly orders: Repository<Order>,
    private readonly notes: Repository<Note>,
    private readonly ds: DataSource,
  ) {}

  // A pessimistic write lock holds the row until the transaction ends.
  markShipped(id: number) {
    return this.ds.transaction(async (manager) => {
      const order = await manager.findOneOrFail(Order, {
        where: { id },
        lock: { mode: "pessimistic_write" },
      });
      order.status = "shipped";
      return manager.save(order);
    });
  }

  async applyOrder(id: number, dto: OrderDto) {
    const order = await this.orders.findOneByOrFail({ id });
    if (order.version !== dto.version) throw new Error("the order changed");
    Object.assign(order, dto);
    return this.orders.save(order);
  }

  // A new entity has no newer row to overwrite.
  async open(status: string) {
    const order = this.orders.create({ status, total: 0 });
    await this.orders.save(order);
    const other = new Order();
    other.status = status;
    return this.orders.save(other);
  }

  // Loaded and saved unchanged: TypeORM sends no update.
  async touch(id: number) {
    const order = await this.orders.findOneByOrFail({ id });
    return this.orders.save(order);
  }

  // An entity without `@VersionColumn` declares no optimistic locking.
  async edit(id: number) {
    const note = await this.notes.findOneByOrFail({ id });
    note.body = "edited";
    await this.notes.save(note);
    return this.notes.update(id, { body: "again" });
  }

  rename(id: number, version: number, status: string) {
    return this.orders.update({ id, version }, { status });
  }

  cancel(id: number, version: number) {
    return this.orders
      .createQueryBuilder()
      .update(Order)
      .set({ status: "cancelled" })
      .where("id = :id", { id })
      .andWhere("row_version = :version", { version })
      .execute();
  }
}

export function closeOrder(manager: EntityManager, id: number, version: number) {
  return manager.update(Order, { id, version }, { status: "archived" });
}
