import { defineConfig } from "tsup";

const entries = ["src/cli.ts", "src/commands.ts"];

export default defineConfig([
  {
    entry: entries,
    format: ["esm"],
    dts: true,
    clean: true,
  },
  {
    entry: entries,
    format: ["cjs"],
    dts: true,
    clean: false,
    define: { "import.meta.url": "__filename" },
  },
]);
