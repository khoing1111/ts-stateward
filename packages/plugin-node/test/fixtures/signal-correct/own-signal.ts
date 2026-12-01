// A type of the project that is named `AbortSignal` is not the platform's: it carries no cancellation.
type AbortSignal = { readonly reason: string };

export async function poll(url: string, ctx: { signal: AbortSignal }): Promise<Response> {
  console.log(ctx.signal.reason);
  return fetch(url);
}

export async function pollOptional(url: string, options: { signal?: AbortSignal }) {
  console.log(options.signal?.reason);
  return fetch(url);
}
