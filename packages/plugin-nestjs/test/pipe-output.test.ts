import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { main } from "stateward";
import { check, fixture, shown } from "./helpers.js";

const RULE = "nestjs/input-type-mismatch";

/** The `receives` line of each parameter that `stateward routes` prints. */
async function receives(name: string): Promise<string[]> {
  let stdout = "";
  await main(["routes", "--no-cache"], {
    cwd: fixture(name),
    stdout: (text) => (stdout += text),
    stderr: () => undefined,
    color: false,
  });
  return stdout
    .split("\n")
    .filter((line) => line.includes(" receives "))
    .map((line) => line.trim().replace(/\s+/g, " "));
}

describe("nestjs/input-type-mismatch: what a pipe gives, compared with the declared type", () => {
  it("reports a pipe whose output the parameter's type does not take", () => {
    const found = shown(check("pipe-output", [RULE]), (file) => readFileSync(file, "utf8"));
    expect(found).toEqual([
      {
        kind: "problem",
        file: "items.controller.ts",
        at: "id",
        message: "`id` is declared `string` but `ParseIntPipe` gives `number`",
        hint: "declare `id` as `number`, or use a pipe that gives `string`",
      },
      {
        kind: "problem",
        file: "items.controller.ts",
        at: "day",
        message: "`day` is declared `string` but `ToDatePipe` gives `Date`",
        hint: "declare `day` as `Date`, or use a pipe that gives `string`",
      },
      {
        kind: "problem",
        file: "items.controller.ts",
        at: "size",
        message: "`size` is declared `number` but `ParseIntPipe` gives `number | undefined`",
        hint: "declare `size` as `number | undefined`, or use a pipe that gives `number`",
      },
      {
        kind: "problem",
        file: "items.controller.ts",
        at: "tags",
        message: "`tags` is declared `string` but `ParseArrayPipe` gives an array",
        hint: "declare `tags` as an array, or use a pipe that gives `string`",
      },
    ]);
  });

  it("says what each parameter receives, `undefined` included under `optional`", async () => {
    expect(await receives("pipe-output")).toEqual([
      `id @Param("id", ParseIntPipe) string receives number, from ParseIntPipe ${RULE}`,
      'id @Param("id", ParseIntPipe) number receives number, from ParseIntPipe',
      'id @Param("id", ParseUUIDPipe) Uuid receives string, from ParseUUIDPipe',
      `day @Param("day", ToDatePipe) string receives Date, from ToDatePipe ${RULE}`,
      'day @Param("day", ToDatePipe) Date receives Date, from ToDatePipe',
      'count @Param("count", LoadCountPipe) number receives Promise<number>, from LoadCountPipe',
      'page @Query("page", new ParseIntPipe({ optional: true })) number | undefined receives number or undefined, from ParseIntPipe',
      `size @Query("size", new ParseIntPipe({ optional: true })) number receives number or undefined, from ParseIntPipe ${RULE}`,
      'ids @Query("ids", new ParseArrayPipe({ items: Number })) number[] receives array, from ParseArrayPipe',
      `tags @Query("tags", new ParseArrayPipe()) string receives array, from ParseArrayPipe ${RULE}`,
      'limit @Query("limit", new DefaultValuePipe(10), ParseIntPipe) number receives number, from ParseIntPipe',
    ]);
  });
});

describe("nestjs/input-type-mismatch: a pipe output that holds a type parameter", () => {
  it("is not checked, never a mismatch: `T[]`, `Promise<T>` and a generic `transform`", () => {
    const found = shown(check("pipe-output-generic", [RULE]), (file) => readFileSync(file, "utf8"));
    expect(found.map(({ kind, at, message }) => ({ kind, at, message }))).toEqual(
      [
        { at: "ids", pipe: "SplitPipe", output: "T[]" },
        { at: "n", pipe: "LoadPipe", output: "Promise<T>" },
        { at: "q", pipe: "SamePipe", output: "T" },
      ].map(({ at, pipe, output }) => ({
        kind: "unknown",
        at,
        message: `not checked: whether \`${at}\` takes what \`${pipe}\` gives: its output \`${output}\` is not a concrete type`,
      })),
    );
  });
});
