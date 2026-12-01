import type { Order } from "./orders.check.js";

export function responseOrder(text: string): Order {
  return JSON.parse(text) as Order;
}
