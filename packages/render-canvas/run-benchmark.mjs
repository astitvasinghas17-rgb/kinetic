import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("../../", import.meta.url)));
const cli = resolve(root, "node_modules/@playwright/test/cli.js");
const child = spawn(
  process.execPath,
  [
    cli,
    "test",
    "-c",
    "packages/render-canvas/playwright.config.ts",
    "--grep",
    "benchmark",
    "--workers=1",
    "--reporter=line",
  ],
  {
    cwd: root,
    env: {
      ...process.env,
      RUN_CANVAS_BENCH: "1",
      RUN_RENDERER_E2E_BENCH: "1",
    },
    stdio: "inherit",
  },
);
child.on("exit", (code) => process.exit(code ?? 1));
