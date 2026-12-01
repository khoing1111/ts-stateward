import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createChecker, parseConfig } from "@stateward/core";
import { expectMessageStandard } from "@stateward/core/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { react } from "../src/index.js";

/**
 * `stableHooks` entries that name one member of a hook's result (`"use*Query.refetch"`,
 * `"use*Mutation[0]"`): that member keeps its identity, the rest of the result does not.
 */
describe("react/effect-response-race: `stableHooks` entries for one member of a hook's result", () => {
  // Inside the package, so `react` resolves from its own node_modules.
  const dir = mkdtempSync(path.join(fileURLToPath(new URL(".", import.meta.url)), ".members-"));

  const component = (deps: string): void => {
    writeFileSync(
      path.join(dir, "Posts.tsx"),
      [
        'import { useEffect, useState } from "react";',
        'import { useGetUserQuery, useSaveUserMutation } from "api-kit";',
        "",
        "export function Posts({ id }: { id: string }) {",
        "  const { data, refetch } = useGetUserQuery(id);",
        "  const [save] = useSaveUserMutation();",
        "  const [posts, setPosts] = useState<string[]>([]);",
        "  useEffect(() => {",
        "    if (data === undefined) return;",
        "    void fetch(`/users/${data.id}/posts`)",
        "      .then((response) => response.json() as Promise<string[]>)",
        "      .then(setPosts);",
        `  }, [${deps}]);`,
        '  return <ul onClick={() => save(id)}>{posts.join(",")}</ul>;',
        "}",
        "",
      ].join("\n"),
    );
  };

  beforeAll(() => {
    writeFileSync(
      path.join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          strict: true,
          module: "NodeNext",
          moduleResolution: "NodeNext",
          target: "ES2022",
          lib: ["ES2022", "DOM"],
          jsx: "react-jsx",
          noEmit: true,
          types: [],
        },
        include: ["*.tsx"],
      }),
    );
    const lib = path.join(dir, "node_modules", "api-kit");
    mkdirSync(lib, { recursive: true });
    writeFileSync(
      path.join(lib, "package.json"),
      '{ "name": "api-kit", "version": "1.0.0", "types": "index.d.ts" }\n',
    );
    writeFileSync(
      path.join(lib, "index.d.ts"),
      [
        "export type User = { id: string };",
        "export declare function useGetUserQuery(id: string): { data: User | undefined; refetch: () => void };",
        "export declare function useSaveUserMutation(): [(id: string) => void, { isLoading: boolean }];",
        "",
      ].join("\n"),
    );
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function messages(stableHooks: readonly string[]): string[] {
    const parsed = parseConfig(
      {
        plugins: [react()],
        rules: {
          "react/effect-response-race": "error",
          "react/dependency-changes-every-render": ["warning", { stableHooks }],
        },
      },
      dir,
    );
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const result = createChecker({ config: parsed.value, cwd: dir, cache: false }).check();
    const ours = result.findings.filter((one) => one.ruleId === "react/effect-response-race");
    expectMessageStandard(ours);
    return ours.map((one) => one.message);
  }

  const RTK = ["use*Query.refetch", "use*Mutation[0]", "useLazy*Query[0]"];
  const RACE =
    "`fetch(…)` takes an AbortSignal the effect never passes: an answer for an old `data` can overwrite a newer one";

  it("still reports `data` in the dependencies when only `refetch` and the trigger are named", () => {
    component("data, refetch, save");
    expect(messages(RTK)).toEqual([RACE]);
  });

  it("takes the named members as stable: an effect on them alone runs once", () => {
    component("refetch, save");
    expect(messages(RTK)).toEqual([]);
  });

  it("takes every member as stable for an entry that names the hook alone", () => {
    component("data, refetch, save");
    expect(messages(["use*Query", "use*Mutation"])).toEqual([]);
  });
});
