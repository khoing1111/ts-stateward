export type Order = { id: string; total: number };

export function save(order: Order): void {
  console.log(order.id);
}

export function readOrder(text: string): Order {
  const body = JSON.parse(text);
  const order: Order = body;
  save(JSON.parse(text));
  console.log(order, body);
  return body;
}

export async function totalOf(response: Response): Promise<number> {
  const data = await response.json();
  return data.total;
}

export const port = Number(process.env.PORT);
export const debug = Boolean(process.env.DEBUG);

export function first(rows: unknown): Order | undefined {
  if (Array.isArray(rows)) return rows[0];
  return undefined;
}

export async function load(url: string): Promise<Order> {
  const res = await fetch(url);
  return res.json();
}

export function loadLater(url: string): Promise<Order> {
  return fetch(url).then((res) => res.json());
}

export function cached(raw: string | null): Order | null {
  return raw ? JSON.parse(raw) : null;
}

export function orDefault(raw: string | undefined): Order {
  return JSON.parse(raw ?? "{}") ?? { id: "", total: 0 };
}

const store = new Map<string, Order>();
export function put(id: string, text: string): void {
  store.set(id, JSON.parse(text));
}

export function inline(text: string): { id: string } {
  const body = JSON.parse(text);
  return body;
}

export function portOf(): number {
  const p = process.env.PORT;
  if (p === undefined) throw new Error("PORT is not set");
  return Number(p);
}

export function idOf(text: string): string {
  const body = JSON.parse(text);
  return String(body.id);
}

export function keysOf(text: string): string[] {
  return Object.keys(JSON.parse(text));
}
