import { bench, describe } from "vitest";
import { createSceneSampler } from "./runtime.js";
import type { SceneIR } from "./ir.js";

function makeBenchmarkScene(objectCount: number): SceneIR {
  const objects = Array.from({ length: objectCount }, (_value, index) => ({
    id: `object${index}`,
    kind: "shape" as const,
    shape: "rect" as const,
    properties: { x: 0 },
  }));
  const tracks = objects.map((object, index) => ({
    id: `main/${object.id}/x`,
    objectId: object.id,
    property: "x",
    keyframes: [
      {
        startSeconds: 0,
        durationSeconds: 1,
        from: 0,
        to: index + 1,
        easing: { type: "named" as const, name: "linear" },
        order: index,
      },
    ],
  }));
  return {
    schemaVersion: 4,
    name: `benchmark-${objectCount}`,
    width: 1280,
    height: 720,
    objects,
    timelines: [
      {
        name: "main",
        colorSpace: "srgb",
        labels: {},
        tracks,
        loops: [],
        durationSeconds: 1,
      },
    ],
    durationSeconds: 1,
  };
}

describe("sampleInto benchmark", () => {
  const bench100 = createSceneSampler(makeBenchmarkScene(100));
  const state100 = bench100.createState();
  const bench1000 = createSceneSampler(makeBenchmarkScene(1_000));
  const state1000 = bench1000.createState();
  const bench10000 = createSceneSampler(makeBenchmarkScene(10_000));
  const state10000 = bench10000.createState();
  let time = 0;

  bench(
    "100 animated objects",
    () => {
      time = (time + 1 / 60) % 1;
      bench100.sampleInto(time, state100);
    },
    { iterations: 1_000, warmupIterations: 100 },
  );
  bench(
    "1,000 animated objects",
    () => {
      time = (time + 1 / 60) % 1;
      bench1000.sampleInto(time, state1000);
    },
    { iterations: 500, warmupIterations: 50 },
  );
  bench(
    "10,000 animated objects",
    () => {
      time = (time + 1 / 60) % 1;
      bench10000.sampleInto(time, state10000);
    },
    { iterations: 100, warmupIterations: 10 },
  );
});
