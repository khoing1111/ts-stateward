import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { main } from "stateward";
import { check, fixture, INPUT_RULES, shown } from "./helpers.js";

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
    .map((line) => line.trim());
}

describe("nestjs: a pipe from a package, judged by the output its types declare; a pipe factory", () => {
  it("reads a concrete output, a defaulted type parameter and a type argument written", async () => {
    expect(await receives("package-pipes")).toEqual([
      'count  @Param("count", ToCountPipe)  string  receives number, from ToCountPipe  nestjs/input-type-mismatch',
      'day  @Param("day", ToDayPipe)  Day  receives Day, from ToDayPipe',
      'day  @Param("day", new ToDayPipe<number>())  string  receives number, from ToDayPipe  nestjs/input-type-mismatch',
      'id  @Param("id", LoosePipe)  string  receives not checked  not checked',
      'id  @Param("id", new OpenPipe())  string  receives not checked  not checked',
      'id  @Param("id", strictPipe(true))  string  receives not checked  not checked',
      'day  @Param("day", samePipe(true))  number  receives number, from ToDayPipe',
    ]);
  });

  it("reports a declared output that the parameter's type does not take", () => {
    const found = shown(check("package-pipes", INPUT_RULES), (file) => readFileSync(file, "utf8"));
    expect(found.filter((one) => one.kind === "problem")).toEqual([
      {
        kind: "problem",
        file: "events.controller.ts",
        at: "count",
        message: "`count` is declared `string` but `ToCountPipe` gives `number`",
        hint: "declare `count` as `number`, or use a pipe that gives `string`",
      },
      {
        kind: "problem",
        file: "events.controller.ts",
        at: "day",
        message: "`day` is declared `string` but `ToDayPipe` gives `number`",
        hint: "declare `day` as `number`, or use a pipe that gives `string`",
      },
    ]);
  });

  it("leaves `any` and a type parameter with no default not checked, with the reason", () => {
    const found = shown(check("package-pipes", INPUT_RULES), (file) => readFileSync(file, "utf8"));
    expect(found.filter((one) => one.kind === "unknown" && one.at !== "strictPipe(true)")).toEqual([
      {
        kind: "unknown",
        file: "events.controller.ts",
        at: "LoosePipe",
        message:
          "not checked: what the pipe `LoosePipe` does to the value: its output is declared `any`",
        hint: "check by hand what `LoosePipe` gives the parameter",
      },
      {
        kind: "unknown",
        file: "events.controller.ts",
        at: "new OpenPipe()",
        message:
          "not checked: what the pipe `OpenPipe` does to the value: its output is `T`, a type parameter with no default",
        hint: "check by hand what `OpenPipe` gives the parameter",
      },
    ]);
  });

  it("leaves a factory not checked when its `return`s give the class different options", () => {
    const found = shown(check("package-pipes", INPUT_RULES), (file) => readFileSync(file, "utf8"));
    expect(found.filter((one) => one.at === "strictPipe(true)")).toEqual([
      {
        kind: "unknown",
        file: "events.controller.ts",
        at: "strictPipe(true)",
        message:
          "not checked: what the pipe `ValidationPipe` does to the value: the factory's `return`s give it different options",
        hint: "write the pipe where it is applied, or one factory for each set of options",
      },
    ]);
  });
});
