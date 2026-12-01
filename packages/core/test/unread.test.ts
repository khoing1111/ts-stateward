import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  followBounded,
  packageVersionOf,
  unread,
  unreadFinding,
  versionMajor,
  versionSatisfies,
} from "../src/index.js";
import type { FollowStep } from "../src/index.js";

let dir = "";

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "stateward-unread-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function write(relative: string, text: string): void {
  const file = path.join(dir, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function manifest(relative: string, dependencies: Record<string, string>): void {
  write(relative, JSON.stringify({ name: "app", dependencies }));
}

const file = (): { file: string } => ({ file: path.join(dir, "src", "main.ts") });

describe("unreadFinding", () => {
  it("says what was not checked and why, with the Unread's own hint first", () => {
    expect(
      unreadFinding(unread("the typeorm version is not known", { hint: "install `typeorm`" }), {
        what: "whether `findOne` ignores `id`",
        hint: "fallback",
      }),
    ).toEqual({
      message: "not checked: whether `findOne` ignores `id`: the typeorm version is not known",
      hint: "install `typeorm`",
    });
    expect(unreadFinding(unread("why"), { what: "this", hint: "fallback" }).hint).toBe("fallback");
  });
});

describe("followBounded", () => {
  const chain = (at: number): FollowStep<number, string> =>
    at === 5 ? { kind: "done", value: "found" } : { kind: "next", next: at + 1 };

  it("gives the answer found within the limit", () => {
    expect(followBounded(0, chain, { limit: 6 })).toEqual({ kind: "done", value: "found" });
  });

  it("is Unread, not a pass, when it runs out of depth", () => {
    expect(followBounded(0, chain, { limit: 3 })).toEqual({
      kind: "unread",
      reason: "stateward follows calls up to 3 levels",
      hint: "state the type or the value nearer to where it is used",
    });
  });

  it("is Unread when the follow comes back to where it was", () => {
    const loop = (at: number): FollowStep<number, string> => ({ kind: "next", next: (at + 1) % 2 });
    const location = { file: "a.ts", start: 1, end: 2 };
    expect(followBounded(0, loop, { limit: 10, noun: "base classes", location })).toEqual({
      kind: "unread",
      reason: "the base classes lead back to a place already followed",
      location,
    });
  });

  it("tells places apart by the key it is given", () => {
    const fresh = (): FollowStep<{ id: number }, string> => ({ kind: "next", next: { id: 1 } });
    expect(followBounded({ id: 1 }, fresh, { limit: 5, key: (at) => at.id })).toMatchObject({
      reason: "the calls lead back to a place already followed",
    });
  });

  it("says level for a limit of one", () => {
    expect(followBounded(0, chain, { limit: 1 })).toMatchObject({
      reason: "stateward follows calls up to 1 level",
    });
  });

  it("passes on an Unread a step gives", () => {
    const stop = (): FollowStep<number, string> => unread("the callee does not resolve");
    expect(followBounded(0, stop, { limit: 3 })).toEqual(unread("the callee does not resolve"));
  });
});

const exact = (version: string, from: "installed" | "lockfile") => ({
  kind: "exact",
  name: "typeorm",
  version,
  from,
});

describe("packageVersionOf", () => {
  it("reads the installed copy first", () => {
    manifest("package.json", { typeorm: "^0.3.0" });
    write("node_modules/typeorm/package.json", JSON.stringify({ version: "0.3.17" }));
    expect(packageVersionOf(file(), "typeorm")).toEqual(exact("0.3.17", "installed"));
  });

  it("reads a scoped package", () => {
    manifest("package.json", { "@nestjs/common": "^11.0.0" });
    write("node_modules/@nestjs/common/package.json", JSON.stringify({ version: "11.1.18" }));
    expect(packageVersionOf(file(), "@nestjs/common")).toMatchObject({ version: "11.1.18" });
  });

  it("is Unread when a copy above the project is outside its range and nothing else says", () => {
    write("node_modules/typeorm/package.json", JSON.stringify({ version: "0.3.17" }));
    manifest("app/package.json", { typeorm: "^0.2.24" });
    expect(packageVersionOf({ file: path.join(dir, "app", "src", "a.ts") }, "typeorm")).toEqual({
      kind: "unread",
      reason:
        "the copy of typeorm installed or locked for the project (0.3.17) is not a version package.json allows (^0.2.24), so the project's version is not known",
      hint: "install `typeorm` for this project, so its copy matches package.json",
    });
  });

  it("passes over a hoisted copy outside the range for a lockfile entry inside it", () => {
    write("node_modules/typeorm/package.json", JSON.stringify({ version: "0.3.17" }));
    manifest("app/package.json", { typeorm: "^0.2.24" });
    write(
      "app/package-lock.json",
      JSON.stringify({ packages: { "node_modules/typeorm": { version: "0.2.45" } } }),
    );
    expect(packageVersionOf({ file: path.join(dir, "app", "src", "a.ts") }, "typeorm")).toEqual(
      exact("0.2.45", "lockfile"),
    );
  });

  it("is Unread when the project's own copy is outside the declared range", () => {
    manifest("package.json", { typeorm: "^0.3.17" });
    write("node_modules/typeorm/package.json", JSON.stringify({ version: "0.3.6" }));
    expect(packageVersionOf(file(), "typeorm")).toMatchObject({
      kind: "unread",
      reason:
        "the installed copy of typeorm (0.3.6) is not a version package.json allows (^0.3.17), so the project's version is not known",
    });
  });

  it("says the installed copy is not the exact version package.json asks for", () => {
    manifest("package.json", { "@acme/kit": "1.0.219" });
    write("node_modules/@acme/kit/package.json", JSON.stringify({ version: "1.0.220" }));
    expect(packageVersionOf(file(), "@acme/kit")).toMatchObject({
      kind: "unread",
      reason:
        "the installed copy of @acme/kit (1.0.220) is not the version package.json asks for (1.0.219), so the project's version is not known",
    });
  });

  it("reads the project's own copy whatever its range says, when the range is not read", () => {
    manifest("package.json", { typeorm: "github:typeorm/typeorm#0.3.20" });
    write("node_modules/typeorm/package.json", JSON.stringify({ version: "0.3.20" }));
    expect(packageVersionOf(file(), "typeorm")).toEqual(exact("0.3.20", "installed"));
  });

  it("reads package-lock.json when nothing is installed", () => {
    manifest("package.json", { typeorm: "^0.3.0" });
    write(
      "package-lock.json",
      JSON.stringify({ packages: { "node_modules/typeorm": { version: "0.3.20" } } }),
    );
    expect(packageVersionOf(file(), "typeorm")).toEqual(exact("0.3.20", "lockfile"));
  });

  it("reads a lockfile again only when it changed", () => {
    manifest("package.json", { typeorm: "^0.3.0" });
    const lock = (version: string): void => {
      write(
        "package-lock.json",
        JSON.stringify({ packages: { "node_modules/typeorm": { version } } }),
      );
    };
    lock("0.3.20");
    expect(packageVersionOf(file(), "typeorm")).toMatchObject({ version: "0.3.20" });
    expect(packageVersionOf(file(), "typeorm")).toMatchObject({ version: "0.3.20" });
    lock("0.3.100");
    expect(packageVersionOf(file(), "typeorm")).toMatchObject({ version: "0.3.100" });
  });

  it("reads the project's importer in pnpm-lock.yaml", () => {
    manifest("apps/api/package.json", { "@nestjs/common": "^10.0.0" });
    write(
      "pnpm-lock.yaml",
      [
        "lockfileVersion: '9.0'",
        "importers:",
        "  .:",
        "    dependencies:",
        "      '@nestjs/common':",
        "        specifier: ^11.0.0",
        "        version: 11.1.0",
        "  apps/api:",
        "    dependencies:",
        "      '@nestjs/common':",
        "        specifier: ^10.0.0",
        "        version: 10.4.22(reflect-metadata@0.2.2)",
        "",
      ].join("\n"),
    );
    const api = { file: path.join(dir, "apps", "api", "src", "main.ts") };
    expect(packageVersionOf(api, "@nestjs/common")).toMatchObject({
      kind: "exact",
      version: "10.4.22",
      from: "lockfile",
    });
  });

  it("reads the top-level dependencies of a pnpm 5 lockfile", () => {
    manifest("package.json", { typeorm: "^0.2.0" });
    write(
      "pnpm-lock.yaml",
      ["lockfileVersion: 5.4", "", "dependencies:", "  typeorm: 0.2.41_pg@8.11.0", ""].join("\n"),
    );
    expect(packageVersionOf(file(), "typeorm")).toEqual(exact("0.2.41", "lockfile"));
  });

  it("reads the entry of the declared range in yarn.lock, berry's and aliases too", () => {
    manifest("package.json", { typeorm: "^0.2.0" });
    write(
      "yarn.lock",
      [
        "typeorm@^0.2.0, typeorm@^0.2.30:",
        '  version "0.2.45"',
        "",
        "typeorm@^0.3.0:",
        '  version "0.3.17"',
        "",
      ].join("\n"),
    );
    expect(packageVersionOf(file(), "typeorm")).toEqual(exact("0.2.45", "lockfile"));
    manifest("package.json", { typeorm: "npm:@acme/typeorm-fork@^0.3.0" });
    write(
      "yarn.lock",
      ['"typeorm@npm:@acme/typeorm-fork@^0.3.0":', "  version: 0.3.21", ""].join("\n"),
    );
    expect(packageVersionOf(file(), "typeorm")).toEqual(exact("0.3.21", "lockfile"));
    const patched = "patch:typeorm@npm%3A0.3.20#./p.patch";
    manifest("package.json", { typeorm: patched });
    write("yarn.lock", [`"typeorm@${patched}::locator=app":`, "  version: 0.3.20", ""].join("\n"));
    expect(packageVersionOf(file(), "typeorm")).toEqual(exact("0.3.20", "lockfile"));
  });

  it("gives the declared range when nothing installed or locked says more", () => {
    manifest("package.json", { typeorm: ">=0.2 <0.4" });
    expect(packageVersionOf(file(), "typeorm")).toEqual({
      kind: "range",
      name: "typeorm",
      range: ">=0.2 <0.4",
    });
  });

  it.each([
    "git+ssh://git@github.com:22/typeorm/typeorm.git",
    "patch:typeorm@npm%3A3.0.0#./p.patch",
    "file:../vendor/typeorm-0.2",
    "https://example.com/typeorm-0.3.20.tgz",
    "latest",
    "catalog:",
    "workspace:^",
  ])("is Unread for %s with nothing installed or locked", (range) => {
    manifest("package.json", { typeorm: range });
    expect(packageVersionOf(file(), "typeorm")).toMatchObject({
      kind: "unread",
      reason: "the typeorm version is not known",
    });
  });

  it.each([
    ["^0.3.17", "0.3.20", true],
    ["^0.3.17", "0.4.0", false],
    ["~0.3", "0.3.99", true],
    ["1.x", "1.4.2", true],
    ["1.x", "2.0.0", false],
    ["*", "9.0.0", true],
    [">=9", "10.3.0", true],
    ["^0.2.0 || ^0.3.0", "0.3.20", true],
    ["<0.3.0", "0.2.45", true],
    [">=0.2 <0.4", "0.3.20", true],
    ["^0.3.0-beta.2", "0.3.0-beta.2", true],
    ["^0.3.0-beta.2", "0.3.20", true],
    ["workspace:^1.2.0", "1.9.0", true],
    ["npm:@acme/fork@^2.1.0", "2.3.0", true],
  ])("reads %s as allowing a hoisted %s: %s", (range, installed, allowed) => {
    manifest("app/package.json", { typeorm: range });
    write("node_modules/typeorm/package.json", JSON.stringify({ version: installed }));
    const read = packageVersionOf({ file: path.join(dir, "app", "a.ts") }, "typeorm");
    expect(read.kind === "exact").toBe(allowed);
  });

  it("is Unread when nothing installed, locked or declared says", () => {
    manifest("package.json", {});
    expect(packageVersionOf(file(), "typeorm")).toEqual({
      kind: "unread",
      reason: "the typeorm version is not known",
      hint: "install `typeorm`, or declare its version in package.json",
    });
  });
});

describe("versionSatisfies and versionMajor", () => {
  const range = (text: string) => ({ kind: "range" as const, name: "typeorm", range: text });
  const at = (version: string) => ({
    kind: "exact" as const,
    name: "typeorm",
    version,
    from: "installed" as const,
  });

  it("answers for an exact version by semver's rules", () => {
    expect(versionSatisfies(at("0.2.45"), "<0.3.0")).toBe(true);
    expect(versionSatisfies(at("0.3.0-beta.2"), "<0.3.0")).toBe(false);
    expect(versionSatisfies(at("1.0.0"), ">=0.3.27")).toBe(true);
  });

  it("answers for a range only when every version in it agrees", () => {
    expect(versionSatisfies(range("^0.2.0"), "<0.3.0")).toBe(true);
    expect(versionSatisfies(range("^0.3.0"), "<0.3.0")).toBe(false);
    expect(versionSatisfies(range(">=0.2 <0.4"), "<0.3.0")).toEqual({
      kind: "unread",
      reason: "package.json allows `typeorm@>=0.2 <0.4`, which spans `<0.3.0`",
      hint: "install `typeorm`, so the version it runs is known",
    });
  });

  it("gives the one major of a range, and Unread when it spans majors", () => {
    expect(versionMajor(at("10.3.1"))).toBe(10);
    expect(versionMajor(range("^10.4.22"))).toBe(10);
    expect(versionMajor(range(">=9"))).toMatchObject({ kind: "unread" });
  });

  it("passes an Unread on", () => {
    const none = unread("the typeorm version is not known");
    expect(versionSatisfies(none, "<0.3.0")).toBe(none);
    expect(versionMajor(none)).toBe(none);
  });
});
