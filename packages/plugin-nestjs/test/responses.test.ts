import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { check, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

const RULES = ["nestjs/body-dropped-by-204"];

function findings(name: string): Shown[] {
  return shown(check(name, RULES), (file) => readFileSync(file, "utf8"));
}

function problem(at: string, message: string, hint: string): Shown {
  return { kind: "problem", file: "users.controller.ts", at, message, hint };
}

describe("nestjs/body-dropped-by-204: reported", () => {
  it("reports bodies a 204 drops", () => {
    expect(findings("responses-flagged")).toEqual([
      problem(
        "remove",
        "`remove` returns a value, but `@HttpCode(204)` sends no body",
        "return nothing, or use status 200 to send the value",
      ),
      problem(
        "removeB",
        "`removeB` returns a value, but `@HttpCode(HttpStatus.NO_CONTENT)` sends no body",
        "return nothing, or use status 200 to send the value",
      ),
    ]);
  });

  it("reports a 204 body as a warning", () => {
    const severities = check("responses-flagged", RULES).map((finding) =>
      finding.kind === "problem" ? finding.severity : finding.kind,
    );
    expect(severities).toEqual(["warning", "warning"]);
  });
});

describe("nestjs/body-dropped-by-204: not reported", () => {
  it("accepts a 204 with no value, and a value under another status", () => {
    expect(findings("responses-correct")).toEqual([]);
  });
});
