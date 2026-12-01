export type Order = { id: string; total: number };

export function first(rows: unknown): Order | undefined {
  if (Array.isArray(rows)) return rows[0];
  return undefined;
}

export function stored(rows: unknown): void {
  if (!Array.isArray(rows)) return;
  const order: Order = rows[0];
  console.log(order, rows[1]);
}
