import { describe, expect, it } from "vitest";
import { parseArgs } from "../src/args.js";
import { machineLimitMb, mayAsk } from "../src/heap.js";
import { EARLIER_RUNS_ENV } from "../src/heap.js";
import { tightMemoryAnswer } from "../src/main.js";
import type { CliEnv } from "../src/main.js";
import type { TightMemory } from "@stateward/core/internal";

const tight: TightMemory = {
  limitMb: 3072,
  neededMb: 2400,
  tsconfig: "/p/tsconfig.json",
  suggestedMb: 5120,
  machineMb: 16_384,
};

function envWith(
  answer: string | undefined,
  environment: Record<string, string> = {},
): { env: CliEnv; said: () => string; asked: () => string[] } {
  let said = "";
  const asked: string[] = [];
  const env: CliEnv = {
    cwd: "/p",
    stdout: () => undefined,
    stderr: (text) => (said += text),
    color: false,
    environment,
    ask:
      answer === undefined
        ? undefined
        : (question) => {
            asked.push(question);
            return answer;
          },
  };
  return { env, said: () => said, asked: () => asked };
}

describe("when a person may be asked", () => {
  const base = {
    stdinIsTerminal: true,
    stdoutIsTerminal: true,
    stderrIsTerminal: true,
    environment: {},
  };
  it("only with a terminal on stdin, the output and the error output, and no CI variable", () => {
    expect(mayAsk(base)).toBe(true);
    expect(mayAsk({ ...base, stdinIsTerminal: false })).toBe(false);
    // `check | less`: the pager holds the terminal.
    expect(mayAsk({ ...base, stdoutIsTerminal: false })).toBe(false);
    expect(mayAsk({ ...base, stderrIsTerminal: false })).toBe(false);
    expect(mayAsk({ ...base, environment: { CI: "true" } })).toBe(false);
    expect(mayAsk({ ...base, environment: { CI: "" } })).toBe(true);
  });

  it("in the second process, when the first one's error output is a terminal", () => {
    expect(
      mayAsk({ ...base, stderrIsTerminal: false, environment: { STATEWARD_STDERR_TTY: "1" } }),
    ).toBe(true);
  });

  it("caps the limit by the machine's share of its memory", () => {
    expect(machineLimitMb(16 * 1024 * 1024 * 1024)).toBe(12_288);
  });
});

describe("the answer to a tight limit", () => {
  it("prints the note and asks once; Enter and y continue", () => {
    for (const reply of ["\n", "y\n", "Y\n"]) {
      const { env, said, asked } = envWith(reply);
      expect(tightMemoryAnswer(tight, false, env)).toBe("continue");
      expect(said()).toContain("stateward: info: memory is tight: ");
      expect(asked()).toEqual(["Continue with 3,072 MB? [Y/n] "]);
    }
  });

  it("stops on n", () => {
    expect(tightMemoryAnswer(tight, false, envWith("n\n").env)).toBe("stop");
    expect(tightMemoryAnswer(tight, false, envWith("No\n").env)).toBe("stop");
  });

  it("never asks without a terminal: the note is printed and the check continues", () => {
    const { env, said } = envWith(undefined);
    expect(tightMemoryAnswer(tight, false, env)).toBe("continue");
    expect(said()).toContain("memory is tight");
  });

  it("does not ask with --yes or STATEWARD_YES=1", () => {
    const flag = envWith("n\n");
    expect(tightMemoryAnswer(tight, true, flag.env)).toBe("continue");
    expect(flag.asked()).toEqual([]);
    const variable = envWith("n\n", { STATEWARD_YES: "1" });
    expect(tightMemoryAnswer(tight, false, variable.env)).toBe("continue");
    expect(variable.asked()).toEqual([]);
    expect(variable.said()).toContain("memory is tight");
  });

  it("says it once for the whole command: --fix checks twice", () => {
    const { env, said, asked } = envWith("\n");
    expect(tightMemoryAnswer(tight, false, env)).toBe("continue");
    expect(tightMemoryAnswer(tight, false, env)).toBe("continue");
    expect(said().match(/memory is tight/g)).toHaveLength(1);
    expect(asked()).toHaveLength(1);
  });

  it("says nothing and asks nothing in a restarted process", () => {
    const { env, said, asked } = envWith("n\n", { [EARLIER_RUNS_ENV]: "1:5000" });
    expect(tightMemoryAnswer(tight, false, env)).toBe("continue");
    expect(said()).toBe("");
    expect(asked()).toEqual([]);
  });
});

describe("--yes on check", () => {
  it("is read on check, init and the commands that run the check engine, refused elsewhere", () => {
    const check = parseArgs(["check", "--yes"]);
    expect(check.ok && check.value).toMatchObject({ kind: "check", yes: true });
    expect(parseArgs(["check"]).ok && parseArgs(["check"])).toMatchObject({
      value: { yes: false },
    });
    expect(parseArgs(["plan", "--yes"]).ok).toBe(true);
    const refused = parseArgs(["explain", "--yes"]);
    expect(!refused.ok && refused.errors[0]).toContain("--yes only applies to init, check");
  });
});
