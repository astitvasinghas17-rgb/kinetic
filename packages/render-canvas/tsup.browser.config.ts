import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/browser-entry.ts"],
  format: ["iife"],
  globalName: "KineticCanvas",
  target: "es2022",
  outDir: "dist/browser",
  noExternal: ["kinetic-motion"],
});
