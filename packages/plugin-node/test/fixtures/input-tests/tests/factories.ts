import type { Order } from "../orders.check.js";

export const databaseUrl = process.env.DATABASE_URL!;

export function orderFrom(text: string): Order {
  return JSON.parse(text) as Order;
}
