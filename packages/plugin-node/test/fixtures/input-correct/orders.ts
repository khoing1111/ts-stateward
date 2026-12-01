export type Order = { id: string; total: number };
export type Mode = "dev" | "prod";

function isOrder(value: unknown): value is Order {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    "total" in value &&
    typeof value.total === "number"
  );
}

function assertOrder(value: unknown): asserts value is Order {
  if (!isOrder(value)) throw new TypeError("not an order");
}

function parseOrder(value: unknown): Order {
  if (!isOrder(value)) throw new TypeError("not an order");
  return value;
}

function parseAs<T>(value: T): Order {
  return parseOrder(value);
}

const schema = {
  parse(value: unknown): Order {
    return parseOrder(value);
  },
};

export function guarded(text: string): Order {
  const body = JSON.parse(text);
  if (isOrder(body)) return body;
  throw new TypeError("not an order");
}

export function asserted(text: string): Order {
  const body = JSON.parse(text);
  assertOrder(body);
  const order: Order = body;
  return order;
}

export function parsed(text: string): Order {
  const order: Order = parseOrder(JSON.parse(text));
  return order;
}

export function generic(text: string): Order {
  return parseAs(JSON.parse(text));
}

export async function viaSchema(response: Response): Promise<Order> {
  return schema.parse(await response.json());
}

export function kept(text: string): unknown {
  const body: unknown = JSON.parse(text);
  return body as unknown;
}

export function modeOf(): Mode {
  const mode = process.env.MODE;
  if (mode === "dev" || mode === "prod") return mode;
  return "dev";
}

export const port = process.env.PORT ?? "3000";
export const sizes = [1, 2] as const;
