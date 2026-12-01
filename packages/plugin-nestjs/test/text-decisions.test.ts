import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { check, INPUT_RULES, shown } from "./helpers.js";

const text = (file: string): string => readFileSync(file, "utf8");

describe("nestjs: a project declaration of a platform name is not the platform's", () => {
  it("reads `process.env` only from Node's `process`, not from a project's own", () => {
    const own = check("config-own-process").map((one) => one.message);
    expect(own.filter((message) => message.includes("process.env"))).toEqual([]);
  });

  it("converts to a platform `Date` only when `@Type(() => Date)` names the platform's", () => {
    const messages = check("validators-own-date", INPUT_RULES).map((one) => one.message);
    expect(messages.filter((message) => message.includes("@IsDate()"))).toEqual([]);
  });

  it("awaits only the platform's `Promise` to find the type a guard gives as the user", () => {
    expect(shown(check("user-own-promise"), text)).toEqual([
      {
        kind: "problem",
        file: "app.ts",
        at: "user",
        message:
          "`user: Payload` on `GET /q/user` is not what its guard sets: `HeaderStrategy.validate()` returns `Promise<Payload>`",
        hint: "type `user` as `Promise<Payload>`, or return `Payload` from `HeaderStrategy.validate`",
      },
    ]);
  });
});
