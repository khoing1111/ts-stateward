import { defineConfig } from "vitest/config";

/**
 * Tests that change process-wide state (the environment, a module mock) keep a fresh worker per
 * file. Every other file shares its worker with the files that run after it: a worker started anew
 * for each of the ~170 files spends about a quarter of the run loading the packs again. A new test
 * file is shared unless it is named here. So does a file that holds much memory while it runs (the
 * run of every pack's fixtures with a type checker per file: about 1.4 GB), so a shared worker does
 * not keep it for the files after it; four shared workers each holding that ran the gate's machine
 * (15 GB) out of memory.
 */
const ISOLATED = [
  "packages/language-server/test/memory.test.ts",
  "packages/cli/test/checker-history.test.ts",
  // Replaces a core module with `vi.mock`: a shared worker may have loaded the real one already.
  "packages/cli/test/warm-sizing.test.ts",
  "packages/cli/test/engine-commands.test.ts",
];

const EXCLUDED = ["**/node_modules/**", "**/dist/**", "**/fixtures/**"];

const common = {
  // Several tests build a TypeScript program or run tsc; the first one in a file also parses the
  // libraries, which on a busy machine can take longer than vitest's default 5 seconds.
  testTimeout: 30_000,
  hookTimeout: 30_000,
  // Loads every pack's rule modules: a test checks a fixture synchronously (vitest.setup.ts).
  setupFiles: ["./vitest.setup.ts"],
};

export default defineConfig({
  test: {
    // The gate's machine has 4 cores; a test that spawns tsc or the CLI keeps one busy.
    maxWorkers: 4,
    projects: [
      {
        extends: true,
        test: {
          ...common,
          name: "isolated",
          include: ISOLATED,
          exclude: EXCLUDED,
          pool: "forks",
          isolate: true,
        },
      },
      {
        extends: true,
        test: {
          ...common,
          name: "shared",
          include: ["packages/*/test/**/*.test.ts", "packages/*/test/**/*.test.tsx"],
          exclude: [...EXCLUDED, ...ISOLATED],
          // A shared worker keeps what every file it ran left in memory. With Node's default heap
          // (about 2 GB) a worker thread ran out partway through the suite and exited with code 1,
          // on a different file each run (2026-11-18, 212 files). Worker processes take a larger
          // heap through execArgv, which a worker thread cannot, and that works on every OS.
          pool: "forks",
          execArgv: ["--max-old-space-size=6144"],
          isolate: false,
        },
      },
    ],
  },
});
