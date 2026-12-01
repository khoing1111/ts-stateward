import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { react } from "../src/index.js";
import { check, fixture, shown } from "./helpers.js";

/**
 * What a call does is read from its contract (its declaration, a signal parameter), never from a
 * package's name or a method's name.
 */
describe("react: calls are known by their contract", () => {
  // Inside the package, so `react` resolves from its own node_modules.
  const dir = mkdtempSync(path.join(fileURLToPath(new URL(".", import.meta.url)), ".contracts-"));

  beforeAll(() => {
    cpSync(path.join(fixture("effects-release"), "tsconfig.json"), path.join(dir, "tsconfig.json"));
    const lib = path.join(dir, "node_modules", "@tanstack", "query-core");
    mkdirSync(lib, { recursive: true });
    writeFileSync(
      path.join(lib, "package.json"),
      '{ "name": "@tanstack/query-core", "version": "5.0.0", "types": "index.d.ts" }\n',
    );
    writeFileSync(
      path.join(lib, "index.d.ts"),
      "export declare function fetchName(id: string, options?: { signal?: AbortSignal }): Promise<string>;\n",
    );
    writeFileSync(
      path.join(dir, "Profile.tsx"),
      [
        'import { useEffect, useState } from "react";',
        'import { fetchName } from "@tanstack/query-core";',
        "",
        "export function Profile({ id }: { id: string }) {",
        '  const [name, setName] = useState("");',
        "  useEffect(() => {",
        "    fetchName(id).then(setName);",
        "  }, [id]);",
        "  return <p>{name}</p>;",
        "}",
        "",
      ].join("\n"),
    );
    writeFileSync(
      path.join(dir, "Listeners.tsx"),
      [
        'import { useEffect, useState } from "react";',
        "",
        "class Panel {",
        "  addEventListener(_type: string, _handler: () => void): void {}",
        "}",
        "const panel = new Panel();",
        "",
        "export function Width() {",
        "  const [width, setWidth] = useState(0);",
        "  useEffect(() => {",
        '    panel.addEventListener("open", () => setWidth(1));',
        '    window.addEventListener("resize", () => setWidth(window.innerWidth));',
        "  }, []);",
        "  return <p>{width}</p>;",
        "}",
        "",
      ].join("\n"),
    );
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const found = (rule: string) =>
    shown(dir, check(dir, {}, [react()])).filter((finding) => finding.rule === `react/${rule}`);

  it("holds a package's loader that takes a signal to the abort, whatever the package", () => {
    expect(found("effect-response-race").map((finding) => finding.at)).toEqual(["fetchName(id)"]);
  });

  it("reads `addEventListener` as a listener only where the platform declares it", () => {
    expect(found("effect-missing-cleanup").map((finding) => finding.at)).toEqual([
      'window.addEventListener("resize", () => setWidth(window.innerWidth))',
    ]);
  });
});
