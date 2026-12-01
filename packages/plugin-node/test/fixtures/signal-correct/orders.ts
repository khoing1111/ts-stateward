import { createHash } from "node:crypto";
import { once } from "node:events";
import type { EventEmitter } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";

type Context = { signal: AbortSignal; userId: string };

export async function fetchUser(id: string, signal?: AbortSignal): Promise<Response> {
  return fetch(`/users/${id}`, { signal });
}

export async function loadOrder(url: string, signal: AbortSignal): Promise<Response> {
  return fetch(url, { signal });
}

export async function waitForRetry(ctx: Context): Promise<void> {
  await sleep(1000, undefined, { signal: ctx.signal });
}

export async function waitForReady(emitter: EventEmitter, { signal }: { signal: AbortSignal }) {
  await once(emitter, "ready", { signal });
}

export async function submit(url: string): Promise<Response> {
  const controller = new AbortController();
  const signal = controller.signal;
  signal.addEventListener("abort", () => controller.abort());
  return fetch(url, { method: "POST", signal });
}

export async function loadPage(id: string, signal: AbortSignal): Promise<Response> {
  return fetchUser(id, signal);
}

export async function withDeadline(url: string, signal: AbortSignal): Promise<Response> {
  return fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) });
}

export async function pass(url: string, options: { signal: AbortSignal }): Promise<Response> {
  return fetch(url, options);
}

/** No signal in scope: nothing to pass. */
export async function plain(url: string): Promise<Response> {
  return fetch(url);
}

export function scoped(url: string, flag: boolean) {
  if (flag) {
    const signal = AbortSignal.timeout(1000);
    void fetch(url, { signal });
  }
  return fetch(url);
}

export async function afterLoop(url: string, signals: readonly AbortSignal[]) {
  for (const each of signals) each.throwIfAborted();
  return fetch(url);
}

export async function withOptions(url: string, opts: { signal?: AbortSignal } = {}) {
  return fetch(url, opts);
}

export async function built(url: string, signal: AbortSignal): Promise<Response> {
  return fetch(new Request(url, { signal }));
}

export async function forward(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, init);
}

/** A function that returns its result at once: there is nothing left to stop. */
export function formatOrder(id: string, options: { signal?: AbortSignal } = {}): string {
  options.signal?.throwIfAborted();
  return `order ${id}`;
}

export async function printOrder(id: string, signal: AbortSignal): Promise<string> {
  return formatOrder(id);
}

/** The signal in scope is `request.signal`, which the request carries. */
export async function resend(request: Request): Promise<Response> {
  return fetch(request);
}

// insight-service (batch 1, #4): the hash is used only by synchronous calls, so it has finished
// before the function goes on; a signal would stop nothing.
export async function uploadKey(body: Buffer, signal: AbortSignal): Promise<string> {
  const digest = createHash("sha256").update(body).digest("hex");
  const hash = createHash("md5");
  hash.update(body);
  return `${digest}-${hash.digest("base64")}`;
}
