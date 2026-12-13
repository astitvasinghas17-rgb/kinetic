import { expect, test } from "@playwright/test";
import {
  absoluteTime,
  animateAt,
  createSceneSampler,
  sampleScene,
  scene,
  type SceneIR,
} from "kinetic-motion";
import type { createCanvasRenderer } from "./src/index.js";

const imageSource =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24'%3E%3Crect width='24' height='24' rx='6' fill='%2338bdf8'/%3E%3C/svg%3E";

test("@e2e-benchmark samples and renders representative scenes", async ({ page }) => {
  test.setTimeout(120_000);
  test.skip(process.env.RUN_RENDERER_E2E_BENCH !== "1", "Run with `corepack pnpm bench:renderer`.");
  await page.goto("http://127.0.0.1:4178/");
  await page.addScriptTag({ url: "/packages/render-canvas/dist/browser/browser-entry.global.js" });

  const cases: Array<{ name: string; ir: SceneIR }> = [
    { name: "plain-100", ir: makeScene("plain-100", 100, "rect") },
    { name: "plain-1000", ir: makeScene("plain-1000", 1_000, "rect") },
    { name: "plain-10000", ir: makeScene("plain-10000", 10_000, "rect") },
    { name: "mixed-100", ir: makeScene("mixed-100", 100, "mixed") },
    { name: "blur-100", ir: makeScene("blur-100", 100, "blur") },
  ];

  const results = [];
  for (const benchmarkCase of cases) {
    const measurements = await page.evaluate(async (ir) => {
      const sampler = window.KineticCanvas.createSceneSampler(ir, "main");
      const state = sampler.createState();
      const canvas = document.createElement("canvas");
      canvas.width = 800;
      canvas.height = 600;
      document.body.replaceChildren(canvas);
      const renderer = window.KineticCanvas.createCanvasRenderer(canvas, ir, {
        observeResize: false,
        devicePixelRatio: 1,
      });
      if (ir.objects.length === 10_000) window.__profileScene = ir;
      await renderer.waitForImages();
      const runFrames = (mode: "sample" | "render" | "combined", frames: number): number => {
        if (mode === "render") sampler.sampleInto(0.5, state);
        const started = performance.now();
        for (let frame = 0; frame < frames; frame += 1) {
          if (mode !== "render") sampler.sampleInto((frame % 60) / 60, state);
          if (mode !== "sample") renderer.render(state);
        }
        return (performance.now() - started) / frames;
      };
      for (let frame = 0; frame < 30; frame += 1) {
        sampler.sampleInto((frame % 60) / 60, state);
        renderer.render(state);
      }
      const values: Record<"sample" | "render" | "combined", number[]> = {
        sample: [],
        render: [],
        combined: [],
      };
      const modes = ["sample", "render", "combined"] as const;
      for (let run = 0; run < 5; run += 1) {
        for (let offset = 0; offset < modes.length; offset += 1) {
          const mode = modes[(offset + run) % modes.length]!;
          values[mode].push(runFrames(mode, 120));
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
      renderer.dispose();
      return {
        objects: ir.objects.length,
        runs: 5,
        sampleMillisecondsPerFrame: summarize(values.sample),
        renderMillisecondsPerFrame: summarize(values.render),
        combinedMillisecondsPerFrame: summarize(values.combined),
      };
    }, benchmarkCase.ir);
    results.push({ name: benchmarkCase.name, ...measurements });
  }

  await page.evaluate(() => {
    const sceneIR = window.__profileScene;
    if (sceneIR === undefined) throw new Error("Missing renderer profiling scene.");
    const sampler = window.KineticCanvas.createSceneSampler(sceneIR, "main");
    const state = sampler.sample(0.5);
    const canvas = document.querySelector("canvas");
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Missing benchmark canvas.");
    const renderer = window.KineticCanvas.createCanvasRenderer(canvas, sceneIR, {
      observeResize: false,
      devicePixelRatio: 1,
    });
    window.__profileRender = () => renderer.render(state);
    window.__disposeProfileRenderer = () => renderer.dispose();
    window.__profileRender();
  });
  const profileSession = await page.context().newCDPSession(page);
  await profileSession.send("Profiler.enable");
  await profileSession.send("Profiler.setSamplingInterval", { interval: 1000 });
  await profileSession.send("Profiler.start");
  const profiledElapsedMilliseconds = await page.evaluate(() => {
    if (window.__profileRender === undefined) throw new Error("Missing renderer profile callback.");
    const started = performance.now();
    for (let frame = 0; frame < 120; frame += 1) window.__profileRender();
    return performance.now() - started;
  });
  const { profile } = await profileSession.send("Profiler.stop");
  await profileSession.detach();
  await page.evaluate(() => window.__disposeProfileRenderer?.());
  const selfTimeByNode = new Map<number, number>();
  const profileSamples = profile.samples ?? [];
  const profileTimeDeltas = profile.timeDeltas ?? [];
  for (let index = 0; index < profileSamples.length; index += 1) {
    const nodeId = profileSamples[index]!;
    selfTimeByNode.set(nodeId, (selfTimeByNode.get(nodeId) ?? 0) + profileTimeDeltas[index]!);
  }
  const hottestFunctions = profile.nodes
    .map((node) => ({ node, selfTime: selfTimeByNode.get(node.id) ?? 0 }))
    .filter((entry) => entry.selfTime > 0)
    .sort((left, right) => right.selfTime - left.selfTime)
    .slice(0, 10)
    .map(({ node, selfTime }) => ({
      function: node.callFrame.functionName || "(anonymous)",
      millisecondsPerFrame: selfTime / 1000 / 120,
    }));
  console.log("Canvas2D sample/render split (ms/frame)", JSON.stringify(results));
  console.log(
    "Chrome DevTools CPU profile for 10k createCanvasRenderer.render calls (self ms/frame)",
    JSON.stringify(hottestFunctions),
  );
  console.log("Profiled renderer wall time (ms/frame)", profiledElapsedMilliseconds / 120);
  expect(results).toHaveLength(5);
  expect(
    results.every(
      (result) =>
        result.runs === 5 &&
        [
          result.sampleMillisecondsPerFrame,
          result.renderMillisecondsPerFrame,
          result.combinedMillisecondsPerFrame,
        ].every(
          (summary) =>
            Number.isFinite(summary.min) &&
            Number.isFinite(summary.median) &&
            Number.isFinite(summary.max) &&
            summary.min >= 0 &&
            summary.min <= summary.median &&
            summary.median <= summary.max,
        ),
    ),
  ).toBe(true);
  expect(hottestFunctions.length).toBeGreaterThan(0);
});

function makeScene(name: string, count: number, kind: "rect" | "mixed" | "blur"): SceneIR {
  const builder = scene(name, 800, 600);
  const animations = [];
  const columns = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / columns);
  const cellWidth = 800 / columns;
  const cellHeight = 600 / rows;

  for (let index = 0; index < count; index += 1) {
    const id = `object${index}`;
    const x = (index % columns) * cellWidth + 2;
    const y = Math.floor(index / columns) * cellHeight + 2;
    const common = { x, y, width: Math.max(4, cellWidth - 4), height: Math.max(4, cellHeight - 4) };
    if (kind === "mixed" && index % 3 === 0) {
      builder.text(id, `Label ${index}`, { ...common, size: 12, fill: "#172554" });
    } else if (kind === "mixed" && index % 3 === 1) {
      builder.image(id, imageSource, common.width, common.height, { x, y, radius: 5 });
    } else {
      builder.shape(id, {
        ...common,
        ...(kind === "mixed" ? { radius: 6 } : {}),
        ...(kind === "blur" ? { radius: 4, blur: 4 } : {}),
        fill: `#${((index * 7919) & 0xffffff).toString(16).padStart(6, "0")}`,
      });
    }
    animations.push(animateAt(absoluteTime(0), id, { x: [x, x + 12] }, 1));
  }
  builder.timeline("main", animations);
  return builder.compile();
}

declare global {
  interface Window {
    KineticCanvas: {
      createCanvasRenderer: typeof createCanvasRenderer;
      createSceneSampler: typeof createSceneSampler;
      sampleScene: typeof sampleScene;
    };
    __profileScene?: SceneIR;
    __profileRender?: () => void;
    __disposeProfileRenderer?: () => void;
  }
}
