import { expect, test } from "@playwright/test";

test("@benchmark compares full redraw with clipped dirty-rectangle redraw", async ({ page }) => {
  test.skip(process.env.RUN_CANVAS_BENCH !== "1", "Run with `corepack pnpm bench:renderer`.");
  await page.goto("http://127.0.0.1:4178/");
  const results = await page.evaluate(() => {
    const cases = [100, 1_000, 10_000];
    return cases.flatMap((count) =>
      [1 / count, 1].map((movingFraction) => {
        const makeCanvas = () => {
          const canvas = document.createElement("canvas");
          canvas.width = 800;
          canvas.height = 600;
          return canvas;
        };
        const full = makeCanvas();
        const dirty = makeCanvas();
        const adaptive = makeCanvas();
        const fullContext = full.getContext("2d")!;
        const dirtyContext = dirty.getContext("2d")!;
        const adaptiveContext = adaptive.getContext("2d")!;
        const columns = Math.ceil(Math.sqrt(count));
        const cellWidth = Math.floor(800 / columns);
        const cellHeight = Math.floor(600 / Math.ceil(count / columns));
        const makeBoxes = () =>
          Array.from({ length: count }, (_value, index) => ({
            x: (index % columns) * cellWidth + 1,
            y: Math.floor(index / columns) * cellHeight + 1,
            width: Math.max(1, cellWidth - 2),
            height: Math.max(1, cellHeight - 2),
            color: `hsl(${index % 360} 70% 55%)`,
          }));
        const fullBoxes = makeBoxes();
        const dirtyBoxes = makeBoxes();
        const adaptiveBoxes = makeBoxes();
        const movingCount = Math.max(1, Math.floor(count * movingFraction));
        const drawBox = (
          context: CanvasRenderingContext2D,
          box: ReturnType<typeof makeBoxes>[number],
        ) => {
          context.fillStyle = box.color;
          context.fillRect(box.x, box.y, box.width, box.height);
        };
        for (let index = 0; index < count; index += 1) {
          drawBox(fullContext, fullBoxes[index]!);
          drawBox(dirtyContext, dirtyBoxes[index]!);
          drawBox(adaptiveContext, adaptiveBoxes[index]!);
        }
        const renderFull = (frame: number) => {
          fullContext.clearRect(0, 0, 800, 600);
          for (let index = 0; index < movingCount; index += 1) {
            fullBoxes[index]!.x = (index % columns) * cellWidth + 1 + (frame % 2);
          }
          for (let index = 0; index < count; index += 1) drawBox(fullContext, fullBoxes[index]!);
        };
        const renderDirty = (frame: number) => {
          let left = 800;
          let top = 600;
          let right = 0;
          let bottom = 0;
          for (let index = 0; index < movingCount; index += 1) {
            const box = dirtyBoxes[index]!;
            const oldX = box.x;
            const nextX = (index % columns) * cellWidth + 1 + (frame % 2);
            left = Math.min(left, oldX, nextX);
            top = Math.min(top, box.y);
            right = Math.max(right, oldX + box.width, nextX + box.width);
            bottom = Math.max(bottom, box.y + box.height);
            box.x = nextX;
          }
          dirtyContext.save();
          dirtyContext.beginPath();
          dirtyContext.rect(left, top, right - left, bottom - top);
          dirtyContext.clip();
          dirtyContext.clearRect(left, top, right - left, bottom - top);
          for (let index = 0; index < count; index += 1) {
            const candidate = dirtyBoxes[index]!;
            if (
              candidate.x < right &&
              candidate.x + candidate.width > left &&
              candidate.y < bottom &&
              candidate.y + candidate.height > top
            ) {
              drawBox(dirtyContext, candidate);
            }
          }
          dirtyContext.restore();
        };
        const renderAdaptive = (frame: number) => {
          let left = 800;
          let top = 600;
          let right = 0;
          let bottom = 0;
          for (let index = 0; index < movingCount; index += 1) {
            const box = adaptiveBoxes[index]!;
            const oldX = box.x;
            const nextX = (index % columns) * cellWidth + 1 + (frame % 2);
            left = Math.min(left, oldX, nextX);
            top = Math.min(top, box.y);
            right = Math.max(right, oldX + box.width, nextX + box.width);
            bottom = Math.max(bottom, box.y + box.height);
            box.x = nextX;
          }
          if ((right - left) * (bottom - top) > 800 * 600 * 0.5) {
            adaptiveContext.clearRect(0, 0, 800, 600);
            for (let index = 0; index < count; index += 1)
              drawBox(adaptiveContext, adaptiveBoxes[index]!);
            return;
          }
          adaptiveContext.save();
          adaptiveContext.beginPath();
          adaptiveContext.rect(left, top, right - left, bottom - top);
          adaptiveContext.clip();
          adaptiveContext.clearRect(left, top, right - left, bottom - top);
          for (let index = 0; index < count; index += 1) {
            const candidate = adaptiveBoxes[index]!;
            if (
              candidate.x < right &&
              candidate.x + candidate.width > left &&
              candidate.y < bottom &&
              candidate.y + candidate.height > top
            ) {
              drawBox(adaptiveContext, candidate);
            }
          }
          adaptiveContext.restore();
        };
        const measure = (render: (frame: number) => void): number => {
          for (let frame = 0; frame < 20; frame += 1) render(frame);
          const start = performance.now();
          for (let frame = 0; frame < 120; frame += 1) render(frame + 20);
          return (performance.now() - start) / 120;
        };
        const timings: Record<"fullMs" | "dirtyMs" | "adaptiveMs", number[]> = {
          fullMs: [],
          dirtyMs: [],
          adaptiveMs: [],
        };
        const renderers = [
          ["fullMs", renderFull],
          ["dirtyMs", renderDirty],
          ["adaptiveMs", renderAdaptive],
        ] as const;
        for (let run = 0; run < 5; run += 1) {
          for (let offset = 0; offset < renderers.length; offset += 1) {
            const [name, render] = renderers[(offset + run) % renderers.length]!;
            timings[name].push(measure(render));
          }
        }
        const summarize = (samples: number[]) => {
          const sorted = [...samples].sort((left, right) => left - right);
          return {
            min: sorted[0]!,
            median: sorted[Math.floor(sorted.length / 2)]!,
            max: sorted[sorted.length - 1]!,
          };
        };
        const fullPixels = fullContext.getImageData(0, 0, 800, 600).data;
        const dirtyPixels = dirtyContext.getImageData(0, 0, 800, 600).data;
        const adaptivePixels = adaptiveContext.getImageData(0, 0, 800, 600).data;
        let pixelsMatch = true;
        let adaptivePixelsMatch = true;
        for (let index = 0; index < fullPixels.length; index += 1) {
          if (fullPixels[index] !== dirtyPixels[index]) {
            pixelsMatch = false;
          }
          if (fullPixels[index] !== adaptivePixels[index]) adaptivePixelsMatch = false;
        }
        return {
          objects: count,
          movingFraction,
          runs: 5,
          fullMs: summarize(timings.fullMs),
          dirtyMs: summarize(timings.dirtyMs),
          adaptiveMs: summarize(timings.adaptiveMs),
          pixelsMatch,
          adaptivePixelsMatch,
        };
      }),
    );
  });

  console.log(
    "Canvas2D redraw strategy benchmark (ms/frame; adaptive fallback at >50% canvas)",
    JSON.stringify(results),
  );
  expect(results).toHaveLength(6);
  expect(
    results.every(
      (result) =>
        result.runs === 5 &&
        [result.fullMs, result.dirtyMs, result.adaptiveMs].every(
          (summary) =>
            Number.isFinite(summary.min) &&
            Number.isFinite(summary.median) &&
            Number.isFinite(summary.max) &&
            summary.min >= 0 &&
            summary.min <= summary.median &&
            summary.median <= summary.max,
        ) &&
        result.pixelsMatch &&
        result.adaptivePixelsMatch,
    ),
  ).toBe(true);
});
