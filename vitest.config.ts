import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/**/*.test.ts"],
    pool: "forks",
    execArgv: ["--expose-gc"],
    coverage: {
      provider: "v8",
      include: ["packages/{core,cli}/src/**/*.ts"],
      exclude: [
        "packages/core/src/**/*.test.ts",
        "packages/core/src/**/*.bench.ts",
        "packages/cli/src/**/*.test.ts",
      ],
      reporter: ["text", "json-summary"],
    },
  },
});
