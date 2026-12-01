// Stub of zod's `safeParse` result: `success: true | false` tells the members apart.
type SafeParse<T> = { success: true; data: T } | { success: false; error: { message: string } };
declare const schema: { safeParse(input: unknown): SafeParse<{ port: number }> };
declare const logger: { error(text: string): void };
// Node's `process.exit` is declared to return `never`; no package types are installed here.
declare const proc: { exit(code?: number): never };
declare function fail(text: string): never;
// Named like an exit, but declared to return: the lines after it run.
declare function exit(code: number): void;

export function portExits(input: unknown): number {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    logger.error(parsed.error.message);
    proc.exit(-1);
  }
  return parsed.data.port;
}

export function portFails(input: unknown): number {
  const parsed = schema.safeParse(input);
  if (!parsed.success) fail(parsed.error.message);
  return parsed.data.port;
}

export function portGoesOn(input: unknown): number | undefined {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    logger.error(parsed.error.message);
    exit(-1);
  }
  logger.error("read");
  return parsed.success ? parsed.data.port : undefined;
}
