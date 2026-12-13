import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: ["**/*.spec.ts"],
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: [["line"]],
  use: {
    browserName: "chromium",
    headless: true,
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 1,
  },
  webServer: {
    command: "corepack pnpm --filter @kinetic-motion/playground dev",
    url: "http://127.0.0.1:5173/apps/playground/",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
