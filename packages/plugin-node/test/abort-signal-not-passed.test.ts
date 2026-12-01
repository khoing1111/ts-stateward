import { describe, expect, it } from "vitest";
import { createChecker, parseConfig } from "@stateward/core";
import { checkFixture } from "@stateward/core/testing";
import { node } from "../src/index.js";
import { ADDONS, check, fixTitles, fixture, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

function findings(name: string): Shown[] {
  return shown(check(name, "abort-signal-not-passed"));
}

function problem(at: string, call: string, signal: string, owner: string, fixed: string): Shown {
  return {
    kind: "problem",
    at,
    message: `\`${call}(…)\` accepts an \`AbortSignal\`, but \`${signal}\` is not passed, so cancelling ${owner} does not stop it`,
    hint: `pass it: \`${fixed}\` (quick fix)`,
  };
}

describe("node/abort-signal-not-passed: reported", () => {
  it("reports each call that accepts a signal and is not given the one in scope", () => {
    expect(findings("signal-flagged")).toEqual([
      problem("fetch(url)", "fetch", "signal", "`loadOrder`", "fetch(url, { signal })"),
      problem(
        "sleep(1000)",
        "sleep",
        "ctx.signal",
        "`waitForRetry`",
        "sleep(1000, undefined, { signal: ctx.signal })",
      ),
      problem(
        'once(emitter, "ready")',
        "once",
        "signal",
        "`waitForReady`",
        'once(emitter, "ready", { signal })',
      ),
      problem(
        'fetch(url, { method: "POST" })',
        "fetch",
        "signal",
        "`submit`",
        'fetch(url, { method: "POST", signal })',
      ),
      problem("fetchUser(id)", "fetchUser", "signal", "`loadPage`", "fetchUser(id, signal)"),
      problem("fetchUser(id)", "fetchUser", "signal", "`loadAll`", "fetchUser(id, signal)"),
      {
        kind: "unknown",
        at: "init",
        message:
          "not checked: whether `init` carries a signal: its `signal` is optional in its type",
        hint: "pass it in the call: `fetch(url, { ...init, signal })`",
      },
      problem("fetch(url)", "fetch", "signal", "the enclosing function", "fetch(url, { signal })"),
      problem(
        "fetch(url)",
        "fetch",
        "opts.signal",
        "`withOptions`",
        "fetch(url, { signal: opts.signal })",
      ),
      problem(
        "new Request(url)",
        "new Request",
        "signal",
        "`requestFor`",
        "new Request(url, { signal })",
      ),
      problem("readLines(path)", "readLines", "signal", "`tail`", "readLines(path, signal)"),
      problem("watch(path)", "watch", "signal", "`tail`", "watch(path, { signal })"),
      {
        kind: "unknown",
        at: "request",
        message: "not checked: whether `request` carries a signal: it is built outside the call",
        hint: "pass it in the call: `fetch(request, { signal })`",
      },
      {
        kind: "unknown",
        at: "...args",
        message: "not checked: whether `...args` carries a signal: the arguments are spread",
        hint: "pass it in the call: `fetch(...args, { signal })`",
      },
      problem(
        'createHash("sha256")',
        "createHash",
        "signal",
        "`checksum`",
        'createHash("sha256", { signal })',
      ),
    ]);
  });

  it("offers a quick fix that writes the signal into the call", () => {
    const [first] = check("signal-flagged", "abort-signal-not-passed");
    expect(first?.kind === "problem" ? first.fixes.map((fix) => fix.title) : []).toEqual([
      "pass `signal` to `fetch`",
    ]);
    expect(
      first?.kind === "problem" ? first.fixes[0]?.edits.map((edit) => edit.newText) : [],
    ).toEqual(["url, { signal }"]);
  });
});

describe("node/abort-signal-not-passed: quick fixes", () => {
  it("compile where they are offered", () => {
    const dir = fixture("signal-flagged");
    const parsed = parseConfig({ plugins: [node()], preset: "recommended", addons: ADDONS }, dir);
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const checker = createChecker({ config: parsed.value, cwd: dir, cache: false });
    const reviewed = checker
      .reviewFixes(
        checker
          .check()
          .findings.filter((finding) => finding.ruleId === "node/abort-signal-not-passed"),
      )
      .map((review) => fixTitles(review.finding));
    expect(reviewed).toEqual([
      ["pass `signal` to `fetch`"],
      ["pass `ctx.signal` to `sleep`"],
      ["pass `signal` to `once`"],
      ["pass `signal` to `fetch`"],
      ["pass `signal` to `fetchUser`"],
      ["pass `signal` to `fetchUser`"],
      [],
      ["pass `signal` to `fetch`"],
      ["pass `opts.signal` to `fetch`"],
      ["pass `signal` to `new Request`"],
      ["pass `signal` to `readLines`"],
      ["pass `signal` to `watch`"],
      [],
      [],
      ["pass `signal` to `createHash`"],
    ]);
  });
});

describe("node/abort-signal-not-passed: not reported", () => {
  it("accepts a signal passed in each place, a signal's own listener, a loop's signal after the loop, a built `Request`, a call whose result cannot still be running or is used only synchronously, and code with no signal", () => {
    expect(findings("signal-correct")).toEqual([]);
  });
});

describe("node/abort-signal-not-passed: an add-on", () => {
  it("is off under `recommended` until `node/abort-signal-not-passed` is listed", () => {
    const { findings } = checkFixture(fixture("signal-flagged"), [node()]);
    expect(findings.filter((one) => one.ruleId === "node/abort-signal-not-passed")).toEqual([]);
  });
});
