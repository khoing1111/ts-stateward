// Probe: `nest3-config.ts` (NestJS 12.5.1, @nestjs/config 12.1.1): with
// `validate` returning strings, `get<number>("TTL")` is the string "60" and `get("PROT")` is
// `undefined`; on `ConfigService<Env, true>` TypeScript rejects `get("PROT")` (TS2345).
export type Env = { PORT: string; TTL: string; DB_URL: string };

export function validate(raw: Record<string, unknown>): Env {
  return { PORT: String(raw.PORT), TTL: String(raw.TTL), DB_URL: String(raw.DB_URL) };
}
