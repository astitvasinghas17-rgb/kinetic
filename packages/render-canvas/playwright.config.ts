import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: ["**/*.visual.spec.ts", "**/*.bench.spec.ts"],
  snapshotPathTemplate: "{testDir}/{testFileName}-snapshots/{arg}{ext}",
  timeout: 45_000,
  expect: {
    timeout: 5_000,
    toHaveScreenshot: {
      animations: "disabled",
      caret: "hide",
      maxDiffPixelRatio: 0.0005,
    },
  },
  reporter: [["line"]],
  use: {
    browserName: "chromium",
    headless: true,
    viewport: { width: 360, height: 220 },
    deviceScaleFactor: 1,
  },
  webServer: {
    command: "node test-server.mjs",
    url: "http://127.0.0.1:4178/",
    reuseExistingServer: !process.env.CI,
    timeout: 15_000,
  },
});
