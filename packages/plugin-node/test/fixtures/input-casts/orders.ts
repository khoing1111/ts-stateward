export type Address = { street: string; zip?: number };
export type Order = {
  id: string;
  status: "open" | "paid";
  total: number;
  note: string | null;
  tags: string[];
  address: Address;
  lines: { sku: string; quantity: number }[];
};
export type Mode = "dev" | "prod";

export function readOrder(text: string): Order {
  const body = JSON.parse(text);
  return body as Order;
}

export async function fetchOrder(url: string): Promise<Order> {
  const response = await fetch(url);
  return (await response.json()) as Order;
}

export function fromCache(raw: unknown): Order {
  return raw as Order;
}

export function twice(text: string): Order {
  const body = JSON.parse(text);
  return body as unknown as Order;
}

export function idOf(text: string): string {
  const { id } = JSON.parse(text);
  return id as string;
}

export const mode = process.env.MODE as Mode;
export const apiKey = process.env.API_KEY!;

export function messageOf(run: () => void): string {
  try {
    run();
    return "";
  } catch (error) {
    return (error as Error).message;
  }
}

export function mock(order: { id: string }): Order {
  return order as unknown as Order;
}

export async function load(url: string): Promise<Order> {
  const res = await fetch(url);
  return res.json() as Promise<Order>;
}

const { SECRET } = process.env;
export const secret = SECRET!;
const env = process.env;
export const token = env.TOKEN!;
