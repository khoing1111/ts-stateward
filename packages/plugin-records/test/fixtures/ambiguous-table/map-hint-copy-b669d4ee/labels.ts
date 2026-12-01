type K = "idle" | "failed";

const labels = { idle: "Idle", failed: "Failed" } as const satisfies Record<K, string>;

export function title(status: K): string {
  return labels[status];
}
