import { createHash } from "node:crypto";
import { once } from "node:events";
import type { EventEmitter } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";

type Context = { signal: AbortSignal; userId: string };

export async function fetchUser(id: string, signal?: AbortSignal): Promise<Response> {
  return fetch(`/users/${id}`, { signal });
}

export async function loadOrder(url: string, signal: AbortSignal): Promise<Response> {
  return fetch(url);
}

export async function waitForRetry(ctx: Context): Promise<void> {
  await sleep(1000);
}

export async function waitForReady(emitter: EventEmitter, { signal }: { signal: AbortSignal }) {
  await once(emitter, "ready");
}

export async function submit(url: string): Promise<Response> {
  const controller = new AbortController();
  const signal = controller.signal;
  return fetch(url, { method: "POST" });
}

export async function loadPage(id: string, signal: AbortSignal): Promise<Response> {
  return fetchUser(id);
}

export async function loadAll(ids: readonly string[], signal: AbortSignal) {
  return Promise.all(ids.map((id) => fetchUser(id)));
}

export async function forward(url: string, init: RequestInit, signal: AbortSignal) {
  return fetch(url, init);
}

export default async function (url: string, signal: AbortSignal): Promise<Response> {
  return fetch(url);
}

export async function withOptions(url: string, opts: { signal?: AbortSignal } = {}) {
  return fetch(url);
}

export function requestFor(url: string, signal: AbortSignal): Request {
  return new Request(url);
}

export async function* readLines(path: string, signal?: AbortSignal): AsyncGenerator<string> {
  signal?.throwIfAborted();
  yield path;
}

export function watch(path: string, options: { signal?: AbortSignal } = {}): EventEmitter {
  throw new Error(`${path} ${String(options.signal)}`);
}

export async function tail(path: string, signal: AbortSignal) {
  for await (const line of readLines(path)) void line;
  return watch(path);
}

export async function resend(signal: AbortSignal, request: Request): Promise<Response> {
  return fetch(request);
}

export async function relay(args: [string, RequestInit], signal: AbortSignal): Promise<Response> {
  return fetch(...args);
}

// The hash is piped into: the stream writes to it after this function returns.
export function checksum(stream: NodeJS.ReadableStream, signal: AbortSignal) {
  const hash = createHash("sha256");
  stream.pipe(hash);
  return hash;
}
