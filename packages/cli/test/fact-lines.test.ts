import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PassThrough, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { main } from "../src/main.js";
import type { CliEnv, ExitCode } from "../src/main.js";

const fixtures = fileURLToPath(new URL("fixtures", import.meta.url));

/* The fact-lines fixture: `read` tags `@throws {RangeError}` and calls `kit`'s `load`, which no
   `facts` line states, so the tag is not checked until a line says what `load` throws. */
let work = "";

beforeEach(() => {
  work = mkdtempSync(path.join(fixtures, "tmp-"));
  cpSync(path.join(fixtures, "fact-lines"), work, { recursive: true });
  cpSync(path.join(work, "packages"), path.join(work, "node_modules"), { recursive: true });
});

afterEach(() => {
  rmSync(work, { recursive: true, force: true });
});

/** A terminal that types each answer at the next prompt (a line ending in `: `), then ends. */
function scripted(answers: readonly string[]): NonNullable<CliEnv["terminal"]> & {
  transcript: () => string;
} {
  const input = new PassThrough();
  const queue = [...answers];
  let transcript = "";
  const output = new Writable({
    write(chunk, _encoding, done) {
      const text = String(chunk);
      transcript += text;
      if (/^[^\n]*: $/.test(text)) {
        const answer = queue.shift();
        if (answer === undefined) input.end();
        else {
          transcript += `${answer}\n`;
          input.write(`${answer}\n`);
        }
      }
      done();
    },
  });
  return { input, output, transcript: () => transcript };
}

async function run(
  argv: readonly string[],
  terminal?: CliEnv["terminal"],
): Promise<{ code: ExitCode; stdout: string }> {
  let stdout = "";
  const env: CliEnv = {
    cwd: work,
    stdout: (text) => (stdout += text),
    stderr: (text) => (stdout += text),
    color: false,
    terminal,
  };
  const code = await main(argv, env);
  return { code, stdout };
}

const config = (): string => readFileSync(path.join(work, "stateward.config.mjs"), "utf8");
const NOT_CHECKED = "1 place not checked (errors/throws-doc-mismatch 1)";

describe("check --fix writes the facts lines the developer picks", { timeout: 60_000 }, () => {
  it("without a terminal it writes none, and says how to choose", async () => {
    const before = config();
    const fixed = await run(["check", "--fix"]);
    expect(fixed.stdout).toContain(
      "1 package call not checked for want of a `facts` line; run `stateward check --fix` in a terminal to choose the lines to write, or `stateward coverage --facts` to list them\n",
    );
    expect(config()).toBe(before);
  });

  it("lists both lines; Enter writes none", async () => {
    const before = config();
    const terminal = scripted([""]);
    await run(["check", "--fix"], terminal);
    expect(terminal.transcript()).toContain(
      [
        "A `facts` line in the config decides these calls; stateward does not choose one for you:",
        "  1. state that `load` throws nothing (1 not checked)",
        "  2. state what `load` throws…",
        "Write which lines (numbers, or Enter for none): ",
      ].join("\n"),
    );
    expect(config()).toBe(before);
  });

  it("writes the line picked, and the next check reads it", async () => {
    expect((await run(["check"])).stdout).toContain(NOT_CHECKED);
    const fixed = await run(["check", "--fix"], scripted(["1"]));
    expect(fixed.stdout).toContain(
      "Wrote 1 facts line in stateward.config.mjs; run `stateward check` to see what it decides.\n",
    );
    // The check before the line was written does not stand for the config now.
    expect(fixed.stdout).not.toContain("No problems.");
    expect(config()).toContain(
      '  include: ["src/**"],\n  facts: { kit: { "@versions": "2.4.0", load: { throws: [] } } },\n};',
    );
    // The tag is checked now: `read` throws only `RangeError`, as it says.
    expect((await run(["check"])).stdout).not.toContain("not checked");
  });

  it("leaves the class for the developer, warns until it is replaced, and asks again on a bad answer", async () => {
    const terminal = scripted(["1 2", "7", "2"]);
    const fixed = await run(["check", "--fix"], terminal);
    expect(terminal.transcript()).toContain("both lines for `load` are chosen; choose one");
    expect(terminal.transcript()).toContain("`7` is not a line number; give numbers from 1 to 2");
    expect(fixed.stdout).toContain(
      "replace `ErrorClass` in stateward.config.mjs with the class each call throws; the config warns until it is replaced\n",
    );
    expect(config()).toContain('load: { throws: ["ErrorClass"] }');
    const checked = await run(["check"]);
    expect(checked.stdout).toContain(
      'stateward: warning: facts["kit"]["load"] (line 7).throws names `ErrorClass`, which stands for a class: replace it with the class the call throws, or leave the list empty when there is none',
    );
    expect(checked.stdout).not.toContain(NOT_CHECKED);
  });

  it("writes nothing into a config whose `facts` is computed, and gives the line to add by hand", async () => {
    writeFileSync(
      path.join(work, "stateward.config.mjs"),
      config().replace('  include: ["src/**"],', '  include: ["src/**"],\n  facts: { ...{} },'),
    );
    const before = config();
    const fixed = await run(["check", "--fix"], scripted(["1"]));
    expect(fixed.stdout).toContain(
      'not written: stateward.config.mjs does not state `facts` as plain objects; add the line by hand: `"kit": { "load": { throws: [] } }`\n',
    );
    expect(config()).toBe(before);
  });

  it("`coverage --facts` lists the call and the block to paste; pasted with `[]`, the call is checked (changed by R132: counted by place)", async () => {
    const listed = await run(["coverage", "--facts"]);
    expect(listed.code).toBe(0);
    expect(listed.stdout).toContain("kit 2.4.0: 1 place\n  load  1\n");
    const block = [
      "facts: {",
      '  "kit": {',
      '    "@versions": "2.4.0",',
      '    load: { throws: ["ErrorClass"] }, // the class it throws, or []: none; decides 1',
      "  },",
      "},",
    ].join("\n");
    expect(listed.stdout).toContain(block);
    const json: unknown = JSON.parse(
      (await run(["coverage", "--facts", "--format", "json"])).stdout,
    );
    expect(json).toMatchObject({ packages: [{ module: "kit", findings: 1 }], block });
    writeFileSync(
      path.join(work, "stateward.config.mjs"),
      config().replace(
        '  include: ["src/**"],',
        `  include: ["src/**"],\n  ${block.replace('["ErrorClass"]', "[]")}`,
      ),
    );
    expect((await run(["coverage", "--facts"])).stdout).toBe(
      "No package call needs a `facts` line.\n",
    );
  });
});
