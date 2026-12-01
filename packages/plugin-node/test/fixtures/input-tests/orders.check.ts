export type Order = { id: string };

export function readOrder(text: string): Order {
  return JSON.parse(text) as Order;
}
