import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const appDirectory = fileURLToPath(new URL(".", import.meta.url));
const workspaceRoot = resolve(appDirectory, "../..");

export default defineConfig({
  root: workspaceRoot,
  base: process.env.VITE_BASE_PATH ?? "/",
  server: {
    fs: { allow: [workspaceRoot] },
  },
  build: {
    outDir: resolve(appDirectory, "dist"),
    emptyOutDir: true,
    rollupOptions: {
      input: resolve(appDirectory, "index.html"),
    },
  },
});
