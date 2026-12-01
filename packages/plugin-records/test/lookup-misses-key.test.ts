import { describe, expect, it } from "vitest";
import type { Finding } from "@stateward/core";
import { typeErrorsOfText } from "@stateward/core/testing";
import { lookupMissesKey } from "../src/lookup-misses-key.js";
import { checkOnly, fixture, says, shown } from "./lookup-helpers.js";

const RULE = "lookup-misses-key";

function unchecked(_map: string, _type: string, access: string): string {
  return `\`${access}\` can be missing, but its type says it never is`;
}

/** The second reading: partial on purpose, so the type says it and each read has a fallback. */
function partial(map: string, key: string, keys: string): string {
  return `- or, if some entries are missing on purpose, type it \`Partial<Record<${keys}, string>>\` and read it with \`${map}[${key}] ?? …\``;
}

/** The key is typed with a separately declared union or enum: the table can be checked against it. */
function declare(map: string, key: string, type: string): string {
  return [
    "one of",
    `- declare \`${map}\` with \`as const satisfies Record<${type}, string>\`, so a missing entry fails to compile`,
    partial(map, key, type),
  ].join("\n");
}

/** The key's type is not declared apart: the keys are named first; a parameter is typed, not declared. */
function give(map: string, key: string, parameter = false): string {
  return [
    "one of",
    parameter
      ? `- name the keys \`${map}\` has in a union type, and type it \`Record<…, string>\`, so a caller must give every entry`
      : `- name the keys \`${map}\` has in a union type, and declare it \`as const satisfies Record<…, string>\`, so a missing entry fails to compile`,
    partial(map, key, "string"),
  ].join("\n");
}

/** A constant key on a record with no fixed keys: type its keys, there is no entry to add. */
function registry(map: string, key: string): string {
  return `give \`${map}\` its real keys (\`Record<${key} | …, …>\`), or handle a missing entry with \`?.\` or \`??\``;
}

function inFile(name: string): readonly Finding[] {
  return checkOnly(fixture(`${RULE}/flagged`), RULE).filter((f) => f.location.file.endsWith(name));
}

describe(`records/${RULE}: a table that is a parameter`, () => {
  it("types the parameter; `as const satisfies` cannot be written on it", () => {
    const dir = fixture(`${RULE}/parameter`);
    const [one, ...rest] = checkOnly(dir, RULE);
    expect(rest).toEqual([]);
    expect(one?.hint).toBe(
      [
        "one of",
        "- type `labels` as `Record<Status, string>`, so a caller must give every entry",
        partial("labels", "status", "Status"),
      ].join("\n"),
    );
    expect(one?.hint).not.toContain("as const satisfies");
  });
});

describe(`records/${RULE}: flagged`, () => {
  it("says an index signature is never checked, and does not list keys the map has", () => {
    expect(shown(inFile("records.ts"))).toEqual([
      says(
        "records.ts",
        unchecked("labels", "Record<string, string>", "labels[status]"),
        declare("labels", "status", "Status"),
      ),
      says(
        "records.ts",
        unchecked("partial", "{ [key: string]: string; idle…", "partial[status]"),
        declare("partial", "status", "Status"),
      ),
      says(
        "records.ts",
        unchecked("labels", "Record<string, string>", "labels[job.kind]"),
        declare("labels", "job.kind", "Status"),
      ),
      says(
        "records.ts",
        unchecked("labels", "Record<string, string>", "labels[status]"),
        declare("labels", "status", "Status"),
      ),
    ]);
  });

  it("covers enum keys, number keys, long lists, generic keys; a constant key on an open record asks for typed keys", () => {
    expect(shown(inFile("other-keys.ts"))).toEqual([
      says(
        "other-keys.ts",
        unchecked("names", "Record<string, string>", "names[color]"),
        declare("names", "color", "Color"),
      ),
      says(
        "other-keys.ts",
        unchecked("sizes", "Record<number, string>", "sizes[level]"),
        give("sizes", "level"),
      ),
      says(
        "other-keys.ts",
        unchecked("names", "Record<string, string>", "names[word]"),
        give("names", "word"),
      ),
      says(
        "other-keys.ts",
        unchecked("map", "Record<string, string>", "map[key]"),
        give("map", "key", true),
      ),
      says(
        "other-keys.ts",
        unchecked("names", "Record<string, string>", 'names["only"]'),
        registry("names", '"only"'),
      ),
      says(
        "other-keys.ts",
        unchecked("names", "Record<string, string>", "names[color]"),
        declare("names", "color", "Color"),
      ),
      says(
        "other-keys.ts",
        unchecked("names", "Record<string, string>", "names[color]"),
        declare("names", "color", "Color"),
      ),
      says(
        "other-keys.ts",
        unchecked("sizes", "Record<number, string>", "sizes[3]"),
        registry("sizes", "3"),
      ),
      says(
        "other-keys.ts",
        unchecked("names", "Record<string, string>", "names[Color.Blue]"),
        registry("names", "Color.Blue"),
      ),
    ]);
  });

  it("asks to type the keys of a registry, and names the cast that hides them", () => {
    expect(shown(inFile("registry.ts"))).toEqual([
      says(
        "registry.ts",
        unchecked("actions", "Record<string, Action>", 'actions["zoom-in"]'),
        'give `actions` its real keys (`Record<"zoom-in" | …, …>`), or handle a missing entry with `?.` or `??`',
      ),
      says(
        "registry.ts",
        '`(response as Record<string, number>)["total_users"]` can be missing, but the cast to `Record<string, number>` says it never is',
        "type `response` where it is made, or handle a missing entry with `??`: the cast drops which keys it has",
      ),
    ]);
  });

  it("reads that a guard on another key, another map, or the wrong branch does not cover", () => {
    expect(shown(inFile("not-guarded.ts")).map((one) => one.message)).toEqual(
      Array.from({ length: 8 }, () =>
        unchecked("labels", "Record<string, string>", "labels[status]"),
      ),
    );
  });

  it("reads that a guard on another key, none, or one that lets a missing key through (`!== false`) leaves as they are", () => {
    const messages = shown(inFile("narrowed-elsewhere.ts")).map((one) => one.message);
    expect(messages.slice(0, 2)).toEqual([
      unchecked("body", "Record<string, string | number>", 'body["count"]'),
      unchecked("body", "Record<string, string | number>", 'body["count"]'),
    ]);
    expect(messages.slice(2)).toEqual([
      expect.stringContaining("`ENABLED[status]` can be missing"),
      expect.stringContaining("`LIMITS[status]` can be missing"),
      // Another variable named `s`, and a key assigned after the guard.
      expect.stringContaining("`COUNT[s]` can be missing"),
      expect.stringContaining("`COUNT[s]` can be missing"),
      // `({ s } = next)`, `[s] = next`, `for (s of list)`, a closure, and `o.k = other`.
      expect.stringContaining("`COUNT[s]` can be missing"),
      expect.stringContaining("`COUNT[s]` can be missing"),
      expect.stringContaining("`COUNT[s]` can be missing"),
      expect.stringContaining("`COUNT[s]` can be missing"),
      expect.stringContaining("`COUNT[o.k]` can be missing"),
      // `Object.assign(o, { k })` writes the key `o.k`.
      expect.stringContaining("`COUNT[o.k]` can be missing"),
      // Keys read from an object or an array are not trusted after a guard; nor a deleted entry.
      expect.stringContaining("`COUNTED[o.k]` can be missing"),
      expect.stringContaining("can be missing"),
      expect.stringContaining("`COUNT[s]` can be missing"),
    ]);
  });

  it("reports a read after an early return on a table whose entries cannot be missing by type, whatever runs between", () => {
    const lines = shown(inFile("runs-between.ts")).map((one) => one.message);
    // An early return does not make a read of a `Record<string, number>` silent: all eleven reads
    // are reported, as in 1.2.0.
    expect(lines).toHaveLength(11);
    expect(lines.every((line) => line.includes("can be missing"))).toBe(true);
  });

  it("never cuts a name, so a long one makes the headline longer than 100", () => {
    const messages = shown(inFile("long-names.ts")).map((one) => one.message);
    expect(messages).toEqual([
      "`labelsForEveryStatusOfTheUploadPipelineInTheApp[theCurrentStatusOfTheUploadPipelineInTheApp]` can be missing, but its type says it never is",
      "`exactLabelsForEveryStatusOfTheUploadPipeline[theCurrentStatusOfTheUploadPipelineInTheApp]` can be missing, but its type says it never is",
    ]);
  });

  it("is an error on the access, without a quick fix, with a note at the declared key type", () => {
    const [first] = checkOnly(fixture(`${RULE}/flagged`), RULE);
    expect(first).toMatchObject({
      kind: "problem",
      ruleId: `records/${RULE}`,
      severity: "error",
      related: [
        {
          location: { start: 5, end: 11 },
          message:
            "`labelsForEveryStatusOfTheUploadPipelineInTheApp` is read with `Status` keys, declared here",
        },
      ],
      fixes: [],
    });
  });
});

describe(`records/${RULE}: not flagged`, () => {
  it("accepts complete maps, optional keys, undefined values, writes, arrays and handled reads", () => {
    expect(shown(checkOnly(fixture(`${RULE}/not-flagged`), RULE))).toEqual([]);
  });

  it("accepts an access that noUncheckedIndexedAccess types as possibly undefined", () => {
    expect(shown(checkOnly(fixture(`${RULE}/not-flagged-unchecked`), RULE))).toEqual([]);
  });
});

describe(`records/${RULE}: the table partial on purpose`, () => {
  const read =
    'export function title(status: Status): string {\n  return labels[status] ?? "Unknown";\n}\n';
  const header = 'type Status = "idle" | "failed";\n\n';

  it("is stated with an annotation that compiles with the read, not with `as const satisfies Partial`", () => {
    const annotated = `${header}const labels: Partial<Record<Status, string>> = { idle: "Idle" };\n\n${read}`;
    const satisfied = `${header}const labels = { idle: "Idle" } as const satisfies Partial<Record<Status, string>>;\n\n${read}`;
    expect(typeErrorsOfText(`export {};\n${annotated}`)).toBe("");
    // The old advice: the literal type has no `failed` entry, so the read does not compile.
    expect(typeErrorsOfText(`export {};\n${satisfied}`)).toContain("TS7053");
  });

  it("is what the page says, with an example the docs tests run", () => {
    const page = lookupMissesKey.meta.explain;
    expect(page).not.toContain("as const satisfies Partial<Record<Status, V>>` states it");
    expect(page).toContain("annotate it with `Partial<Record<Status, V>>`");
    expect(page).toContain('const labels: Partial<Record<Status, string>> = { idle: "Idle" };');
  });
});

describe(`records/${RULE}: a table filled in the function that reads it`, () => {
  it("says to build the entry in the same pass; a table from elsewhere keeps its hint", () => {
    expect(shown(checkOnly(fixture(`${RULE}/filled-here`), RULE))).toEqual([
      {
        file: "pins.ts",
        message: "`steps[KEY]` can be missing, but its type says it never is",
        hint: "`steps` is filled in this function and `steps[KEY]` is read back: build that entry in the same pass, or keep the value you wrote",
      },
      {
        file: "pins.ts",
        message: "`steps[KEY]` can be missing, but its type says it never is",
        hint: registry("steps", '"review"'),
      },
    ]);
  });
});
