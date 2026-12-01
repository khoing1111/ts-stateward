import path from "node:path";
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { checkFixture, expectMessageStandard } from "@stateward/core/testing";
import type { Finding } from "@stateward/core";
import { typeorm } from "../src/index.js";

export function fixture(name: string): string {
  return fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
}

/**
 * The pack's add-ons and convention rules, switched on in every fixture so each rule runs as a
 * team that turns them on would.
 */
export const ADDONS = [
  "typeorm/lost-update",
  "typeorm/query-in-loop",
  "typeorm/where-condition-dropped",
  "typeorm/unstable-page-order",
];

/** The pack's findings of one rule over a fixture project, each held to the message standard. */
export function check(name: string, rule: string): readonly Finding[] {
  const { findings } = checkFixture(fixture(name), [typeorm()], {}, ADDONS, true);
  expectMessageStandard(findings);
  return findings.filter((finding) => finding.ruleId === `typeorm/${rule}`);
}

/** The parts of a finding a test compares: its kind, file, the code it points at, its text. */
export type Shown = {
  kind: Finding["kind"];
  file: string;
  at: string;
  message: string;
  hint: string;
};

export function shown(findings: readonly Finding[]): Shown[] {
  return findings.map((finding) => ({
    kind: finding.kind,
    file: path.basename(finding.location.file),
    at: readFileSync(finding.location.file, "utf8").slice(
      finding.location.start,
      finding.location.end,
    ),
    message: finding.message,
    hint: finding.hint,
  }));
}

/**
 * The pack's findings of one rule over a copy of a fixture outside the repository, with typeorm's
 * types found through `paths`: no copy is installed for it and no lockfile is read, so its version
 * is what `dependencies` in its package.json says, or nothing.
 */
export function checkOutside(
  name: string,
  rule: string,
  dependencies: Readonly<Record<string, string>>,
): readonly Finding[] {
  const dir = mkdtempSync(path.join(tmpdir(), "stateward-typeorm-version-"));
  try {
    cpSync(fixture(name), dir, { recursive: true });
    rmSync(path.join(dir, "package-lock.json"), { force: true });
    const typeormDir = realpathSync(
      fileURLToPath(new URL("../node_modules/typeorm", import.meta.url)),
    );
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "outside", dependencies }),
    );
    writeFileSync(
      path.join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          strict: true,
          module: "NodeNext",
          moduleResolution: "NodeNext",
          target: "ES2022",
          experimentalDecorators: true,
          emitDecoratorMetadata: true,
          skipLibCheck: true,
          noEmit: true,
          types: [],
          paths: { typeorm: [typeormDir] },
        },
        include: ["*.ts"],
      }),
    );
    const { findings } = checkFixture(dir, [typeorm()], {}, ADDONS, true);
    expectMessageStandard(findings);
    return findings.filter((finding) => finding.ruleId === `typeorm/${rule}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
