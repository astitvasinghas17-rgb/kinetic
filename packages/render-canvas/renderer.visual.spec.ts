import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { compileScene, createSceneSampler, sampleScene, scene } from "kinetic-motion";
import { createCanvasRenderer } from "./src/index.js";

const root = resolve(import.meta.dirname, "../..");
const examples = [
  ["loading-spinner", 0.6, ["rotate", "radius", "fill", "opacity"]],
  ["staggered-cards", 0.4, ["opacity", "radius", "fill"]],
  ["spring-card", 0.2, ["scale", "radius", "fill"]],
  ["text-reveal", 0.5, ["text", "opacity", "fill", "radius"]],
  ["image-product", 0.75, ["image", "scale", "opacity", "text", "fill", "radius"]],
  ["blur-glow", 0.35, ["blur", "fill", "radius"]],
] as const;

async function setupRenderer(page: Page, htmlCanvas = true) {
  await page.goto("http://127.0.0.1:4178/");
  await page.addStyleTag({
    content: `@font-face {
      font-family: "Kinetic Snapshot";
      src: url("/packages/render-canvas/test-assets/roboto-latin-400-normal.woff2") format("woff2");
      font-style: normal;
      font-weight: 400;
      font-display: block;
    }
    html, body { margin: 0; width: 320px; height: 180px; background: #fff; }
    canvas { display: block; width: 320px; height: 180px; }`,
  });
  await page.evaluate(async () => {
    await document.fonts.load('16px "Kinetic Snapshot"');
  });
  await page.addScriptTag({ url: "/packages/render-canvas/dist/browser/browser-entry.global.js" });
  return htmlCanvas;
}

for (const [sceneName, timeSeconds, coveredProperties] of examples) {
  test(`matches ${sceneName} at ${timeSeconds}s on pinned Chromium`, async ({ page }) => {
    await setupRenderer(page);
    const source = await readFile(
      resolve(root, `packages/render-canvas/examples/${sceneName}.kin`),
      "utf8",
    );
    const ir = compileScene(source);
    const declaredProperties = new Set([
      ...ir.objects.flatMap((object) => Object.keys(object.properties)),
      ...ir.timelines.flatMap((timeline) => timeline.tracks.map((track) => track.property)),
      ...ir.objects.map((object) => object.kind),
    ]);
    expect(coveredProperties.every((property) => declaredProperties.has(property))).toBe(true);
    const state = sampleScene(ir, timeSeconds);
    const stateBefore = {
      numbers: Array.from(state.numbers),
      colors: Array.from(state.colors),
    };

    await page.evaluate(
      async ({ sceneIR, sampled, devicePixelRatio }) => {
        const canvas = document.createElement("canvas");
        canvas.width = 320;
        canvas.height = 180;
        canvas.style.width = "320px";
        canvas.style.height = "180px";
        document.body.append(canvas);
        const renderer = window.KineticCanvas.createCanvasRenderer(canvas, sceneIR, {
          fontFamily: '"Kinetic Snapshot", sans-serif',
          devicePixelRatio,
          observeResize: false,
        });
        await renderer.waitForImages();
        renderer.render(sampled);
        window.__kineticRenderer = renderer;
      },
      { sceneIR: ir, sampled: state, devicePixelRatio: 1 },
    );

    await expect(page.locator("canvas")).toHaveScreenshot(`${sceneName}.png`);
    const stateAfter = {
      numbers: Array.from(state.numbers),
      colors: Array.from(state.colors),
    };
    expect(stateAfter).toEqual(stateBefore);
    await page.evaluate(() => window.__kineticRenderer?.dispose());
  });
}

test("snapshot suite covers every requested drawable property", () => {
  const covered = new Set(examples.flatMap((example) => example[2]));
  expect([...covered].sort()).toEqual(
    ["blur", "fill", "image", "opacity", "radius", "rotate", "scale", "text"].sort(),
  );
});

test("renders sRGB and linear-sRGB black-to-white midpoints", async ({ page }) => {
  await setupRenderer(page);
  const srgbIR = compileScene(`scene srgb-midpoint 16x16 {
    shape box = rect(w: 16, h: 16, fill: #000)
    timeline main { 0s box : fill #000 -> #fff over 1s }
  }`);
  const linearIR = compileScene(`scene linear-midpoint 16x16 {
    shape box = rect(w: 16, h: 16, fill: #000)
    timeline main(colorSpace: linear-srgb) { 0s box : fill #000 -> #fff over 1s }
  }`);
  const sampledSrgb = sampleScene(srgbIR, 0.5);
  const sampledLinear = sampleScene(linearIR, 0.5);
  const srgbColorOffset = sampledSrgb.channelProperties.indexOf("fill") * 4;
  const linearColorOffset = sampledLinear.channelProperties.indexOf("fill") * 4;
  expect(Array.from(sampledSrgb.colors.slice(srgbColorOffset, srgbColorOffset + 4))).toEqual([
    0.5, 0.5, 0.5, 1,
  ]);
  expect(sampledLinear.colors[linearColorOffset]).toBeCloseTo(0.73535698);

  const pixels = await page.evaluate(
    ({ irs, states }) => {
      const results: number[][] = [];
      for (let index = 0; index < irs.length; index += 1) {
        const canvas = document.createElement("canvas");
        const renderer = window.KineticCanvas.createCanvasRenderer(canvas, irs[index]!, {
          observeResize: false,
          devicePixelRatio: 1,
        });
        renderer.render(states[index]!);
        results.push(Array.from(canvas.getContext("2d")!.getImageData(4, 4, 1, 1).data));
        renderer.dispose();
      }
      return results;
    },
    { irs: [srgbIR, linearIR], states: [sampledSrgb, sampledLinear] },
  );
  expect(pixels[0]).toEqual([128, 128, 128, 255]);
  expect(pixels[1]).toEqual([188, 188, 188, 255]);
});

test("resizes backing storage for devicePixelRatio and preserves logical size", async ({
  page,
}) => {
  await setupRenderer(page);
  const result = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    const renderer = window.KineticCanvas.createCanvasRenderer(
      canvas,
      {
        schemaVersion: 4,
        name: "resize",
        width: 100,
        height: 50,
        objects: [],
        timelines: [
          {
            name: "main",
            colorSpace: "srgb",
            labels: {},
            tracks: [],
            loops: [],
            durationSeconds: 1,
          },
        ],
        durationSeconds: 1,
      },
      { devicePixelRatio: 2, observeResize: false },
    );
    const initial = [canvas.width, canvas.height, renderer.width, renderer.height];
    renderer.resize(120, 60, 1.5);
    const resized = [canvas.width, canvas.height, renderer.width, renderer.height];
    renderer.dispose();
    return { initial, resized };
  });

  expect(result).toEqual({ initial: [200, 100, 100, 50], resized: [180, 90, 120, 60] });
});

test("renders to OffscreenCanvas and retains logical dimensions", async ({ page }) => {
  await setupRenderer(page);
  const supported = await page.evaluate(() => typeof OffscreenCanvas !== "undefined");
  test.skip(!supported, "OffscreenCanvas is unavailable in this browser.");
  const output = await page.evaluate(() => {
    const canvas = new OffscreenCanvas(100, 50);
    const renderer = window.KineticCanvas.createCanvasRenderer(
      canvas,
      {
        schemaVersion: 4,
        name: "offscreen",
        width: 100,
        height: 50,
        objects: [],
        timelines: [
          {
            name: "main",
            colorSpace: "srgb",
            labels: {},
            tracks: [],
            loops: [],
            durationSeconds: 1,
          },
        ],
        durationSeconds: 1,
      },
      { devicePixelRatio: 1, observeResize: false },
    );
    renderer.render({
      objectIds: [],
      channelObjectIds: [],
      channelProperties: [],
      numbers: new Float64Array(),
      colors: new Float64Array(),
    });
    renderer.dispose();
    return [canvas.width, canvas.height];
  });
  expect(output).toEqual([100, 50]);
});

test("caches a shared image, leaves it blank while loading, and draws after load", async ({
  page,
}) => {
  let requests = 0;
  await page.route("**/slow-image.svg", async (route) => {
    requests += 1;
    await new Promise((resolveRequest) => setTimeout(resolveRequest, 150));
    await route.fulfill({
      status: 200,
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="#ff0000"/></svg>`,
    });
  });
  await setupRenderer(page);
  const sceneIR = compileScene(`scene image-loading 20x20 {
    image first = image(src: "http://127.0.0.1:4178/slow-image.svg", w: 20, h: 20)
    image second = image(src: "http://127.0.0.1:4178/slow-image.svg", w: 20, h: 20)
    timeline main {}
  }`);
  const state = sampleScene(sceneIR, 0);
  const pixels = await page.evaluate(
    async ({ sceneIR: ir, sampled }) => {
      const canvas = document.createElement("canvas");
      let loaded = 0;
      const renderer = window.KineticCanvas.createCanvasRenderer(canvas, ir, {
        observeResize: false,
        onImageLoad: () => {
          loaded += 1;
        },
      });
      renderer.render(sampled);
      const beforeLoad = canvas.getContext("2d")!.getImageData(10, 10, 1, 1).data[3];
      await renderer.waitForImages();
      renderer.render(sampled);
      const afterLoad = Array.from(canvas.getContext("2d")!.getImageData(10, 10, 1, 1).data);
      renderer.dispose();
      return { beforeLoad, afterLoad, loaded };
    },
    { sceneIR, sampled: state },
  );

  expect(requests).toBe(1);
  expect(pixels.beforeLoad).toBe(0);
  expect(pixels.afterLoad[0]).toBe(255);
  expect(pixels.afterLoad[3]).toBe(255);
  expect(pixels.loaded).toBe(1);
});

test("reports image loading failures instead of returning a success-shaped result", async ({
  page,
}) => {
  await page.route("**/missing-image.svg", async (route) => {
    await route.fulfill({ status: 404, body: "missing" });
  });
  await setupRenderer(page);
  const sceneIR = compileScene(`scene image-error 20x20 {
    image missing = image(src: "http://127.0.0.1:4178/missing-image.svg", w: 20, h: 20)
    timeline main {}
  }`);
  const result = await page.evaluate(async (ir) => {
    const canvas = document.createElement("canvas");
    const renderer = window.KineticCanvas.createCanvasRenderer(canvas, ir, {
      observeResize: false,
    });
    try {
      await renderer.waitForImages();
      return "unexpected-success";
    } catch (error) {
      return error instanceof AggregateError ? error.message : String(error);
    } finally {
      renderer.dispose();
    }
  }, sceneIR);

  expect(result).toContain('Failed to load image "http://127.0.0.1:4178/missing-image.svg"');
});

test("applies Canvas2D blur to sampled drawable bounds", async ({ page }) => {
  await setupRenderer(page);
  const sceneIR = compileScene(`scene blur 50x50 {
    shape halo = rect(x: 15, y: 15, w: 20, h: 20, fill: #fff, blur: 5)
    timeline main {}
  }`);
  const sampled = sampleScene(sceneIR, 0);
  const edgeAlpha = await page.evaluate(
    ({ ir, state }) => {
      const canvas = document.createElement("canvas");
      const renderer = window.KineticCanvas.createCanvasRenderer(canvas, ir, {
        observeResize: false,
      });
      renderer.render(state);
      const alpha = canvas.getContext("2d")!.getImageData(11, 25, 1, 1).data[3];
      renderer.dispose();
      return alpha;
    },
    { ir: sceneIR, state: sampled },
  );

  expect(edgeAlpha).toBeGreaterThan(0);
});

test("resets to identity before drawing a plain rect after a transformed object", async ({
  page,
}) => {
  await setupRenderer(page);
  const sceneIR = compileScene(`scene transform-order 50x50 {
    shape rotated = rect(x: 20, y: 20, w: 10, h: 10, fill: #f00, rotate: 45)
    shape plain = rect(x: 2, y: 2, w: 8, h: 8, fill: #00f)
    timeline main {}
  }`);
  const sampled = sampleScene(sceneIR, 0);
  const pixel = await page.evaluate(
    ({ ir, state }) => {
      const canvas = document.createElement("canvas");
      const renderer = window.KineticCanvas.createCanvasRenderer(canvas, ir, {
        observeResize: false,
        devicePixelRatio: 1,
      });
      renderer.render(state);
      const result = Array.from(canvas.getContext("2d")!.getImageData(4, 4, 1, 1).data);
      renderer.dispose();
      return result;
    },
    { ir: sceneIR, state: sampled },
  );

  expect(pixel).toEqual([0, 0, 255, 255]);
});

test("optimized rendering matches the reference path across animated mixed scenes", async ({
  page,
}) => {
  await setupRenderer(page);
  const sceneIR = compileScene(`scene renderer-parity 160x90 {
    shape translucent = rect(x: 4, y: 5, w: 42, h: 26, fill: rgba(255, 0, 0, 0.2), opacity: 0.3)
    shape rounded = rect(x: 58, y: 5, w: 42, h: 30, radius: 9, fill: #f00)
    text label = "Parity" (x: 4, y: 48, size: 18, fill: #172554)
    image mark = image(src: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24'%3E%3Crect width='24' height='24' rx='6' fill='%2338bdf8'/%3E%3C/svg%3E", w: 24, h: 24, x: 118, y: 8, radius: 6)
    timeline main {
      0s translucent : x 4 -> 16, opacity 0.3 -> 0.85, fill rgba(255, 0, 0, 0.2) -> rgba(0, 0, 255, 0.9) over 1s
      0s rounded : rotate 0 -> 28, fill #f00 -> #0f0 over 1s
      0s label : x 4 -> 14, opacity 1 -> 0.55 over 1s
      0s mark : scale 1 -> 0.8, opacity 0.25 -> 1 over 1s
    }
  }`);

  const mismatchCount = await page.evaluate(async (ir) => {
    const optimizedCanvas = document.createElement("canvas");
    const referenceCanvas = document.createElement("canvas");
    optimizedCanvas.width = referenceCanvas.width = 160;
    optimizedCanvas.height = referenceCanvas.height = 90;
    document.body.append(optimizedCanvas, referenceCanvas);
    const optimized = window.KineticCanvas.createCanvasRenderer(optimizedCanvas, ir, {
      fontFamily: '"Kinetic Snapshot", sans-serif',
      devicePixelRatio: 1,
      observeResize: false,
    });
    const reference = window.KineticCanvas.createCanvasRenderer(referenceCanvas, ir, {
      fontFamily: '"Kinetic Snapshot", sans-serif',
      devicePixelRatio: 1,
      observeResize: false,
      testOnlyForceReferencePath: true,
    });
    await Promise.all([optimized.waitForImages(), reference.waitForImages()]);
    const sampler = window.KineticCanvas.createSceneSampler(ir, "main");
    const state = sampler.createState();
    const optimizedContext = optimizedCanvas.getContext("2d", { willReadFrequently: true });
    const referenceContext = referenceCanvas.getContext("2d", { willReadFrequently: true });
    if (optimizedContext === null || referenceContext === null) {
      throw new Error("Unable to create parity-test canvas contexts.");
    }
    let mismatches = 0;
    for (let frame = 0; frame < 24; frame += 1) {
      sampler.sampleInto(frame / 23, state);
      optimized.render(state);
      reference.render(state);
      const actual = optimizedContext.getImageData(0, 0, 160, 90).data;
      const expected = referenceContext.getImageData(0, 0, 160, 90).data;
      for (let index = 0; index < actual.length; index += 1) {
        if (actual[index] !== expected[index]) mismatches += 1;
      }
    }
    optimized.dispose();
    reference.dispose();
    return mismatches;
  }, sceneIR);

  expect(mismatchCount).toBe(0);
});

test("keeps retained heap growth low across 100 renders of 10,000 plain rects", async ({
  page,
}) => {
  await setupRenderer(page);
  const builder = scene("renderer-allocation", 800, 600);
  for (let index = 0; index < 10_000; index += 1) {
    builder.shape(`rect${index}`, {
      x: (index % 100) * 8,
      y: Math.floor(index / 100) * 6,
      width: 6,
      height: 4,
      fill: "#336699",
    });
  }
  builder.timeline("main", []);
  const ir = builder.compile();
  const state = sampleScene(ir, 0);
  await page.evaluate(
    ({ sceneIR, sampled }) => {
      const canvas = document.createElement("canvas");
      canvas.width = 800;
      canvas.height = 600;
      const renderer = window.KineticCanvas.createCanvasRenderer(canvas, sceneIR, {
        devicePixelRatio: 1,
        observeResize: false,
      });
      document.body.append(canvas);
      for (let frame = 0; frame < 5; frame += 1) renderer.render(sampled);
      window.__allocationRender = () => renderer.render(sampled);
    },
    { sceneIR: ir, sampled: state },
  );
  const session = await page.context().newCDPSession(page);
  await session.send("HeapProfiler.enable");
  await session.send("HeapProfiler.collectGarbage");
  const before = await session.send("Runtime.getHeapUsage");
  await page.evaluate(() => {
    if (window.__allocationRender === undefined)
      throw new Error("Missing renderer allocation test callback.");
    for (let frame = 0; frame < 100; frame += 1) window.__allocationRender();
  });
  await session.send("HeapProfiler.collectGarbage");
  const after = await session.send("Runtime.getHeapUsage");
  await session.detach();

  expect(after.usedSize - before.usedSize).toBeLessThan(2 * 1024 * 1024);
});

declare global {
  interface Window {
    KineticCanvas: {
      createCanvasRenderer: typeof createCanvasRenderer;
      createSceneSampler: typeof createSceneSampler;
      sampleScene: typeof sampleScene;
    };
    __kineticRenderer?: ReturnType<typeof createCanvasRenderer>;
    __allocationRender?: () => void;
  }
}
