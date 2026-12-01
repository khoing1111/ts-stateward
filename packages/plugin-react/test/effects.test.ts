import { describe, expect, it } from "vitest";
import { checkFixture } from "@stateward/core/testing";
import { react } from "../src/index.js";
import { check, fixture, shown, type Shown } from "./helpers.js";

const EFFECTS = fixture("effects");
/** Depends on @tanstack/react-query and on the React Compiler. */
const QUERY = fixture("effects-query");
const RACE = ["react/effect-race"];

const plugin = react();
const findings = (dir: string, addons: readonly string[] = RACE): Shown[] =>
  shown(dir, check(dir, {}, [plugin], addons));
const ofRule = (rule: string, dir: string = EFFECTS): Shown[] =>
  findings(dir).filter((finding) => finding.rule === `react/${rule}`);

const subscriptions: Shown[] = [
  {
    rule: "react/effect-missing-cleanup",
    severity: "warning",
    file: "ChatRoom.tsx",
    at: "chat.subscribe(room, (message) => setMessages((current) => [...current, message]))",
    message: "`chat.subscribe(…)` returns an unsubscribe function that the effect never calls",
    hint: "return it as the cleanup: `return chat.subscribe(…);`",
    notes: [],
    fixes: [],
  },
  {
    rule: "react/effect-missing-cleanup",
    severity: "warning",
    file: "ChatRoom.tsx",
    at: "presence.subscribe(setOnline)",
    message: "`presence.subscribe(…)` returns a subscription that the effect never ends",
    hint: "end it in the cleanup: `return () => subscription.unsubscribe();`",
    notes: [],
    fixes: [],
  },
  {
    rule: "react/effect-missing-cleanup",
    severity: "warning",
    file: "ChatRoom.tsx",
    at: "bus.on(event, onEvent)",
    message: "`bus.on(…)` returns an unsubscribe function that the effect never calls",
    hint: "keep it (`const unsubscribe = bus.on(…)`) and call it in the cleanup: `unsubscribe();`",
    notes: [],
    fixes: [],
  },
];

const expected: Shown[] = [
  {
    rule: "react/effect-missing-cleanup",
    severity: "warning",
    file: "ChatRoom.tsx",
    at: "new WebSocket(url)",
    message: "effect opens a `WebSocket` and never closes it",
    hint: "close it in the cleanup: `return () => socket.close();`",
    notes: [],
    fixes: [],
  },
  {
    rule: "react/effect-copies-derived-value",
    severity: "warning",
    file: "ProfilePage.tsx",
    at: "setFullName(`${first} ${last}`)",
    message:
      "`fullName` is copied from `first` and `last` in an effect: each change first renders a stale value",
    hint: "compute it while rendering, and remove the state and the effect:\n    const fullName = `${first} ${last}`;",
    notes: [],
    fixes: [],
  },
  {
    rule: "react/state-copies-prop",
    severity: "warning",
    file: "ProfilePage.tsx",
    at: "setDraft(props.name)",
    message:
      "effect overwrites the draft `draft` with `props.name` whenever it changes: edits are lost",
    hint: 'one of\n- drop the effect and render `<NameEditor key={…}>` so the draft starts over when `name` changes\n- or if the prop is meant to reset `draft` this way, list it under the rule\'s `ignore` option:\n    { ignore: ["draft"] }',
    notes: ["ProfilePage.tsx: useState(props.name): `draft` starts as `props.name`"],
    fixes: [],
  },
  {
    rule: "react/effect-copies-derived-value",
    severity: "warning",
    file: "SearchBox.tsx",
    at: "setVisible(filterUsers(users, query))",
    message:
      "`visible` is copied from `users` and `query` in an effect: each change first renders a stale value",
    hint: "compute it while rendering (in `useMemo` if `filterUsers` is slow), and remove the state and the effect:\n    const visible = filterUsers(users, query);",
    notes: [],
    fixes: [],
  },
  {
    rule: "react/effect-loops",
    severity: "error",
    file: "SearchBox.tsx",
    at: "setFilters({ ...filters, page: 1 })",
    message:
      "render loop: the effect sets `filters`, one of its own dependencies, to a new value each time",
    hint: [
      "one of",
      "- read the state through an updater, so the effect no longer depends on `filters` (remove it from the dependencies):",
      "    setFilters((current) => ({ ...current, page: 1 }))",
      "- or set it only when it must change: put an `if` that compares the old and the new value around `setFilters`",
      "- or make the change in the event that causes it",
    ].join("\n"),
    notes: [],
    fixes: [],
  },
  {
    rule: "react/effect-copies-derived-value",
    severity: "warning",
    file: "SearchBox.tsx",
    at: "setLabel(query)",
    message: "`label` is copied from `query` in an effect: each change first renders a stale value",
    hint: "compute it while rendering, and remove the state and the effect:\n    const label = query;",
    notes: [],
    fixes: [],
  },
  {
    rule: "react/effect-missing-cleanup",
    severity: "warning",
    file: "Timer.tsx",
    at: "setInterval(() => setSeconds((current) => current + 1), 1000)",
    message: "effect starts an interval and never clears it: it keeps running after unmount",
    hint: "keep its id and clear it in the cleanup: `const id = setInterval(…); return () => clearInterval(id);`",
    notes: [],
    fixes: [],
  },
  {
    rule: "react/effect-missing-cleanup",
    severity: "warning",
    file: "Timer.tsx",
    at: "setTimeout(() => setVisible(false), 3000)",
    message: "effect starts a timeout that sets `visible` and never clears it",
    hint: "keep its id and clear it in the cleanup: `const id = setTimeout(…); return () => clearTimeout(id);`",
    notes: [],
    fixes: [],
  },
  {
    rule: "react/effect-loops",
    severity: "error",
    file: "Timer.tsx",
    at: "setCount(count + 1)",
    message:
      "render loop: the effect sets `count`, one of its own dependencies, to a new value each time",
    hint: [
      "one of",
      "- read the state through an updater, so the effect no longer depends on `count` (remove it from the dependencies):",
      "    setCount((current) => current + 1)",
      "- or set it only when it must change: put an `if` that compares the old and the new value around `setCount`",
      "- or make the change in the event that causes it",
    ].join("\n"),
    notes: [],
    fixes: [],
  },
  {
    rule: "react/effect-loops",
    severity: "error",
    file: "Timer.tsx",
    at: "setRenders((current) => current + 1)",
    message: "render loop: the effect runs after every render and sets `renders` to a new value",
    hint: [
      "one of",
      "- set it only when it must change: put an `if` that compares the old and the new value around `setRenders`",
      "- or make the change in the event that causes it",
    ].join("\n"),
    notes: [],
    fixes: [],
  },
  {
    rule: "react/effect-missing-cleanup",
    severity: "warning",
    file: "WindowSize.tsx",
    at: 'window.addEventListener("resize", () => setWidth(window.innerWidth))',
    message: "`resize` listener on `window` is an inline function: no cleanup can remove it",
    hint: 'keep the handler in a variable (`const onResize = …`), then `return () => window.removeEventListener("resize", onResize)`',
    notes: [],
    fixes: [],
  },
  {
    rule: "react/effect-missing-cleanup",
    severity: "warning",
    file: "WindowSize.tsx",
    at: 'window.addEventListener("resize", onResize)',
    message: "effect adds a `resize` listener to `window` and never removes it",
    hint: 'remove it in the cleanup: `return () => window.removeEventListener("resize", onResize)`',
    notes: [],
    fixes: [],
  },
  {
    rule: "react/effect-missing-cleanup",
    severity: "warning",
    file: "WindowSize.tsx",
    at: "new ResizeObserver(([entry]) => setSize(entry?.contentRect.width ?? 0))",
    message: "effect creates a `ResizeObserver` and never disconnects it",
    hint: "disconnect it in the cleanup: `return () => observer.disconnect();`",
    notes: [],
    fixes: [],
  },
];

const notChecked: Shown[] = [
  {
    rule: "react/effect-missing-cleanup",
    severity: "unknown",
    file: "Timer.tsx",
    at: "setInterval(() => setNow(Date.now()), 1000)",
    message:
      "not checked: whether the cleanup stops the interval: the cleanup is not written in the effect",
    hint: "undo it in the returned function itself (`removeEventListener`, `clearInterval`, `disconnect`, …), so it can be checked",
    notes: [],
    fixes: [],
  },
];

const compiled: Shown[] = [
  {
    rule: "react/effect-copies-derived-value",
    severity: "warning",
    file: "Profile.tsx",
    at: "setFullName(`${first} ${last}`)",
    message:
      "`fullName` is copied from `first` and `last` in an effect: each change first renders a stale value",
    hint: "compute it while rendering, and remove the state and the effect:\n    const fullName = `${first} ${last}`;",
    notes: [],
    fixes: [],
  },
  {
    rule: "react/effect-response-race",
    severity: "warning",
    file: "Profile.tsx",
    at: "setUser(await fetchUser(userId))",
    message: "response race: an answer for an old `userId` can overwrite a newer one",
    // The hint names no package: a dependency in package.json does not say what a file uses.
    hint: "ignore a response that arrives after the effect is cleaned up (check `ignore` before `setUser` once it answers):\n    let ignore = false;\n    return () => { ignore = true; };",
    notes: ["Profile.tsx: fetchUser(userId): the request that can answer late"],
    fixes: [],
  },
];

const byRule = (rule: string): Shown[] =>
  expected.filter((finding) => finding.rule === `react/${rule}`);

describe("react/effect-copies-derived-value: a profile header and a user filter", () => {
  it("reports an effect that only copies a value computed from props and state, with the line to write", () => {
    expect(ofRule("effect-copies-derived-value")).toEqual(byRule("effect-copies-derived-value"));
  });
  it("says nothing of a state also set by an event, or a value already computed while rendering", () => {
    expect(ofRule("effect-copies-derived-value").map((finding) => finding.at)).toEqual([
      "setFullName(`${first} ${last}`)",
      "setVisible(filterUsers(users, query))",
      "setLabel(query)",
    ]);
  });
});

describe("react/state-copies-prop: a name editor", () => {
  it("reports useState(prop) re-synced by an effect, once, with where it starts; a draft the user edits gets only the `key` fix", () => {
    expect(ofRule("state-copies-prop")).toEqual(byRule("state-copies-prop"));
  });
});

describe("react/effect-loops: search filters and counters", () => {
  it("reports an unconditional set to a new value of a state in the effect's dependencies, or with none listed", () => {
    expect(ofRule("effect-loops")).toEqual(byRule("effect-loops"));
  });
  it("says nothing of a guarded set, or a set to the same value", () => {
    const at = ofRule("effect-loops").map((finding) => finding.at);
    expect(at).not.toContain("setCount(count - 1)");
    expect(at).not.toContain("setLabel(query)");
  });
});

describe("react/effect-missing-cleanup: a chat subscription, window resize, timers", () => {
  it("reports what an effect starts and never stops, with the cleanup to return", () => {
    expect(
      ofRule("effect-missing-cleanup").filter((finding) => finding.severity !== "unknown"),
    ).toEqual(byRule("effect-missing-cleanup"));
  });
  it("reads a method as a subscription only when `subscribeMethods` lists it, and takes another method of the same object with the same arguments as its end", () => {
    const listed = shown(
      EFFECTS,
      check(
        EFFECTS,
        { "react/effect-missing-cleanup": ["warning", { subscribeMethods: ["subscribe", "on"] }] },
        [plugin],
        RACE,
      ),
    ).filter(
      (finding) =>
        finding.rule === "react/effect-missing-cleanup" &&
        finding.severity !== "unknown" &&
        !finding.at.startsWith("new "),
    );
    // `BusListener` ends `bus.on(event, onEvent)` with `bus.off(event, onEvent)`: not reported.
    expect(listed.filter((finding) => finding.file === "ChatRoom.tsx")).toEqual(subscriptions);
  });
  it("is not checked (info) when the cleanup hands the id to a function in another module", () => {
    expect(findings(EFFECTS).filter((finding) => finding.severity === "unknown")).toEqual(
      notChecked,
    );
  });
});

describe("react/effect-response-race: a profile card and a search box", () => {
  it("guesses nothing about a `.then` on a call that takes no signal, or local state in the dependencies", () => {
    // ProfileCard's `fetchUser(userId).then(…)` and SearchBox's `query` from useState: the add-on
    // guesses only a write after an await with a prop or route parameter in the dependencies.
    expect(ofRule("effect-response-race")).toEqual([]);
  });
  it("stays on with the React Compiler, like the whole group, and names no data-fetching package", () => {
    expect(findings(QUERY)).toEqual(compiled);
  });
});

describe("react: effects findings", () => {
  it("are the same, in the same order, on a second run", () => {
    const first = checkFixture(EFFECTS, [react()], {}, RACE).findings;
    const second = checkFixture(EFFECTS, [react()], {}, RACE).findings;
    expect(second).toEqual(first);
    expect(findings(EFFECTS)).toHaveLength(expected.length + notChecked.length);
  });
});
