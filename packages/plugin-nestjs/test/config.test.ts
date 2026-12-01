import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { check } from "./helpers.js";

const RULE = ["nestjs/config-type-mismatch"];

function findings(name: string): Record<string, string>[] {
  return check(name, RULE).map((finding) => ({
    kind: finding.kind === "problem" ? finding.severity : finding.kind,
    at: readFileSync(finding.location.file, "utf8").slice(
      finding.location.start,
      finding.location.end,
    ),
    message: finding.message,
    hint: finding.hint,
  }));
}

const MISMATCH = {
  kind: "error",
  message: '`get<number>("TTL")` reads `TTL`, which `Env` types as `string`',
  hint: "convert it in `validate`, or read it as `string`",
};

describe("nestjs/config-type-mismatch: reported", () => {
  it("does not check keys outside the validated type, reports `get<T>` that disagrees with it, and untyped reads as info", () => {
    expect(findings("config-flagged")).toEqual([
      { ...MISMATCH, at: 'this.config.get<number>("TTL")' },
      {
        kind: "unknown",
        at: '"PROT"',
        message: "not checked: what `PROT` holds: the key is outside the validated type `Env`",
        hint: "use `PORT`, or add `PROT` to `Env`",
      },
      {
        kind: "info",
        at: 'this.config.get("DB_URL")',
        message: '`config.get("DB_URL")` returns `any`: `ConfigService` has no type',
        hint: "inject `ConfigService<Env, true>` and read with `{ infer: true }`",
      },
      { ...MISMATCH, at: 'this.typed.get<number>("TTL")' },
      {
        kind: "unknown",
        at: '"SECRET_KEY"',
        message:
          "not checked: what `SECRET_KEY` holds: the key is outside the validated type `Env`",
        hint: "add `SECRET_KEY` to `Env`, so `validate` checks it",
      },
      {
        kind: "unknown",
        at: '"REGION"',
        message: "not checked: what `REGION` holds: the key is outside the validated type `Env`",
        hint: "add `REGION` to `Env`, so `validate` checks it",
      },
    ]);
  });
});

describe("nestjs/config-type-mismatch: not reported", () => {
  it("accepts typed reads with `{ infer: true }`, `get<T>` that agrees, and `registerAs`", () => {
    expect(findings("config-correct")).toEqual([]);
  });
});

describe("nestjs/config-type-mismatch: not checked", () => {
  it("says so once at a Joi schema, and checks no read", () => {
    expect(findings("config-joi")).toEqual([
      {
        kind: "unknown",
        at: "validationSchema: Joi.object({ TTL: Joi.number().default(60) })",
        message:
          "not checked: whether `ConfigService` reads match the config type: a Joi `validationSchema` has no TypeScript type",
        hint: "replace `validationSchema` with `validate: (raw) => schema.parse(raw)` declared to return the config's type",
      },
    ]);
  });

  it("says so at a `validate` with no declared return type", () => {
    expect(findings("config-unread")).toEqual([
      {
        kind: "unknown",
        at: "validate: (raw) => ({ PORT: String(raw.PORT) })",
        message:
          "not checked: whether `ConfigService` reads match the config type: `validate` has no declared return type",
        hint: "declare what `validate` returns, for example `(raw: Record<string, unknown>): Env`",
      },
    ]);
  });
});
