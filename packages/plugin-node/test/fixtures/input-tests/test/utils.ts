import type { Order } from "../orders.check.js";

export function sampleOrder(text: string): Order {
  return JSON.parse(text) as Order;
}
