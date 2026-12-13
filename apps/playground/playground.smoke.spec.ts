import { expect, test } from "@playwright/test";

const customScene = `scene smoke-scene 360x240 {
  shape box = rect(x: 20, y: 30, w: 120, h: 80, radius: 12, fill: #2563eb)
  timeline main { 0s box : x 20 -> 180 over 1s }
}`;

test.beforeEach(async ({ page }) => {
  await page.goto("http://127.0.0.1:5173/apps/playground/");
});

test("loads the editor, preview, timeline, and example list", async ({ page }) => {
  await expect(page.getByRole("heading", { name: "Scene source" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Canvas output" })).toBeVisible();
  await expect(page.locator("#preview-canvas")).toHaveAttribute("data-scene-name", "spring-card");
  await expect(page.locator("#example-select option")).toHaveCount(10);
  await expect(page.locator("#label-markers")).toBeVisible();
});

test("recompiles edits and keeps the last valid scene visible on compiler errors", async ({
  page,
}) => {
  const editor = page.locator(".cm-content");
  await editor.fill(customScene);
  const canvas = page.locator("#preview-canvas");
  await expect(canvas).toHaveAttribute("data-scene-name", "smoke-scene");
  const validFrame = await canvas.evaluate((element) => (element as HTMLCanvasElement).toDataURL());

  await editor.fill("scene invalid 360x240 { shape box = rect(bogus: 1) timeline main {} }");
  await expect(page.locator(".cm-lintRange-error")).toBeVisible();
  await expect(page.locator("#status")).toContainText(/line \d+, column \d+: Use one of:/i);
  await expect(canvas).toHaveAttribute("data-scene-name", "smoke-scene");
  await expect
    .poll(() => canvas.evaluate((element) => (element as HTMLCanvasElement).toDataURL()))
    .toBe(validFrame);
});

test("scrubbing samples and redraws a different frame", async ({ page }) => {
  const canvas = page.locator("#preview-canvas");
  const firstFrame = await canvas.evaluate((element) => (element as HTMLCanvasElement).toDataURL());
  await page.locator("#playhead").evaluate((element) => {
    const range = element as HTMLInputElement;
    range.value = "0.5";
    range.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(page.locator("#time-readout")).toHaveText("0.50s");
  await expect
    .poll(() => canvas.evaluate((element) => (element as HTMLCanvasElement).toDataURL()))
    .not.toBe(firstFrame);
});

test("round-trips a scene through the compressed URL hash", async ({ page, context }) => {
  await page.locator(".cm-content").fill(customScene);
  await expect(page.locator("#preview-canvas")).toHaveAttribute("data-scene-name", "smoke-scene");
  await page.getByRole("button", { name: "Share scene" }).click();
  await expect(page.locator("#status")).toHaveText("Shareable URL updated");
  const sharedUrl = page.url();
  expect(new URL(sharedUrl).hash.length).toBeGreaterThan(1);

  const sharedPage = await context.newPage();
  await sharedPage.goto(sharedUrl);
  await expect(sharedPage.locator("#preview-canvas")).toHaveAttribute(
    "data-scene-name",
    "smoke-scene",
  );
  await expect(sharedPage.locator(".cm-content")).toContainText("scene smoke-scene 360x240");
});

test("toggles theme, playback, and speed controls", async ({ page }) => {
  await page.getByRole("button", { name: "Toggle color theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await page.getByLabel("Playback speed").selectOption("2");
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
});
