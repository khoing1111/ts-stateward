import type { Order } from "./order.js";

export function readOrder(text: string): Order {
  return JSON.parse(text) as Order;
}
