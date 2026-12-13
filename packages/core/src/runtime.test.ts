import fc from "fast-check";
import process from "node:process";
import { describe, expect, it } from "vitest";
import {
  absoluteTime,
  animateAt,
  compileScene,
  createSceneSampler,
  createTimelineScheduler,
  label,
  sampleScene,
  sampleReducedMotionScene,
  scene,
  type FrameDriver,
} from "./index.js";

function makeScene(count = 1) {
  const builder = scene("runtime", 100, 100);
  const animations = [];
  for (let index = 0; index < count; index += 1) {
    const id = `object${index}`;
    builder.shape(id, { x: 2, opacity: 1 });
    animations.push(animateAt(absoluteTime(0), id, { x: [0, 100], opacity: [0, 1] }, 1));
  }
  builder.timeline("main", [label("midpoint", absoluteTime(0.5)), ...animations]);
  return builder.compile();
}

describe("pure scene sampler", () => {
  it("samples deterministic numeric values and leaves compiled IR untouched", () => {
    const ir = makeScene();
    const before = JSON.stringify(ir);
    const first = sampleScene(ir, 0.25);
    const repeated = sampleScene(ir, 0.25);

    expect(first).toEqual(repeated);
    expect(first.numbers[0]).toBe(25);
    expect(JSON.stringify(ir)).toBe(before);
  });

  it("clamps negative and beyond-end sample times", () => {
    const ir = makeScene();
    expect(sampleScene(ir, -100).numbers[0]).toBe(0);
    expect(sampleScene(ir, 100).numbers[0]).toBe(100);
  });

  it("provides a static reduced-motion pose for finite and unbounded timelines", () => {
    const finite = makeScene();
    const infinite = compileScene(`scene reduced 10x10 { shape card = rect(x: 0)
      timeline main { loop(infinite) { 0s card : x 0 -> 10 over 1s } }
    }`);

    expect(sampleReducedMotionScene(finite).numbers[0]).toBe(100);
    expect(sampleReducedMotionScene(infinite).numbers[0]).toBe(0);
  });

  it("uses initial object properties before the first keyframe and after a gap", () => {
    const ir = compileScene(`scene state 10x10 { shape card = rect(x: 7)
      timeline main {
        1s card : x 10 -> 20 over 0.5s
        3s card : x 30 -> 40 over 0.5s
      }
    }`);
    const sample = sampleScene(ir, 2);

    expect(sample.numbers[0]).toBe(20);
    expect(sample.channelProperties).toEqual(["x"]);
  });

  it("uses a binary-search latest-start rule and later declaration on equal starts", () => {
    const ir = compileScene(`scene overlap 10x10 { shape card = rect(x: -1)
      timeline main {
        0s card : x 0 -> 10 over 2s
        1s card : x 20 -> 40 over 2s
        1s card : x 60 -> 80 over 2s
      }
    }`);

    expect(sampleScene(ir, 0.5).numbers[0]).toBe(2.5);
    expect(sampleScene(ir, 1.5).numbers[0]).toBe(65);
  });

  it("completes zero-duration keyframes immediately at their start", () => {
    const ir = compileScene(`scene instant 10x10 { shape card = rect(x: 3)
      timeline main { 0.5s card : x 8 -> 9 over 0s }
    }`);

    expect(sampleScene(ir, 0.49).numbers[0]).toBe(3);
    expect(sampleScene(ir, 0.5).numbers[0]).toBe(9);
  });

  it("uses premultiplied-alpha sRGB interpolation by default", () => {
    const ir = compileScene(`scene color 10x10 { shape card = rect(fill: #000)
      timeline main { 0s card : fill #000 -> #fff over 1s }
    }`);

    expect(Array.from(sampleScene(ir, 0.5).colors.slice(0, 4))).toEqual([0.5, 0.5, 0.5, 1]);
    expect(Array.from(sampleScene(ir, 1).colors.slice(0, 4))).toEqual([1, 1, 1, 1]);
    expect(ir.objects[0]?.properties.fill).toEqual({ r: 0, g: 0, b: 0, a: 1 });
  });

  it("supports opt-in premultiplied-alpha linear-sRGB interpolation", () => {
    const ir = compileScene(`scene color-space 10x10 { shape card = rect(fill: #000)
      timeline main(colorSpace: linear-srgb) {
        0s card : fill #000 -> #fff over 1s
      }
    }`);

    expect(ir.timelines[0]?.colorSpace).toBe("linear-srgb");
    expect(sampleScene(ir, 0.5).colors[0]).toBeCloseTo(0.73535698);
  });

  it("interpolates transparent colors in premultiplied alpha", () => {
    const ir =
      compileScene(`scene transparent-color 10x10 { shape card = rect(fill: rgba(0, 0, 0, 0))
      timeline main { 0s card : fill rgba(0, 0, 0, 0) -> #f00 over 1s }
    }`);
    const halfway = sampleScene(ir, 0.5).colors;

    expect(Array.from(halfway.slice(0, 4))).toEqual([1, 0, 0, 0.5]);
  });

  it("preserves opaque sRGB interpolation", () => {
    const ir = compileScene(`scene opaque-color 10x10 { shape card = rect(fill: #f00)
      timeline main { 0s card : fill #f00 -> #00f over 1s }
    }`);

    expect(Array.from(sampleScene(ir, 0.5).colors.slice(0, 4))).toEqual([0.5, 0, 0.5, 1]);
  });

  it("parses rgb(), rgba(), and CSS named colors at compile time", () => {
    const ir = compileScene(`scene colors 10x10 {
      shape rgbColor = rect(fill: rgb(255, 0, 0))
      shape rgbaColor = rect(fill: "rgba(0, 0, 255, 0.5)")
      shape namedColor = rect(fill: tomato)
      shape percentColor = rect(fill: rgb(50%, 0%, 0%))
      timeline main {
        0s rgbColor : fill rgb(255, 0, 0) -> rgba(0, 0, 255, 0.5) over 1s
      }
    }`);

    expect(ir.objects[0]?.properties.fill).toEqual({ r: 1, g: 0, b: 0, a: 1 });
    expect(ir.objects[1]?.properties.fill).toMatchObject({ r: 0, g: 0, b: 1, a: 0.5 });
    expect(ir.objects[2]?.properties.fill).toMatchObject({ r: 1, a: 1 });
    expect(ir.objects[3]?.properties.fill).toMatchObject({ r: 0.5 });
    expect(Array.from(sampleScene(ir, 0.5).colors.slice(0, 4))).toEqual([2 / 3, 0, 1 / 3, 0.75]);
  });

  it("lands spring transitions at the target with near-zero velocity at duration", () => {
    const ir = compileScene(`scene spring 10x10 { shape card = rect(x: 0)
      timeline main {
        0s card : x 0 -> 10 over 0.3s ease(spring(stiffness: 180, damping: 14))
      }
    }`);

    expect(sampleScene(ir, 0.04).numbers[0]).toBeGreaterThan(10);
    const positionAt998 = sampleScene(ir, 0.2994).numbers[0]!;
    const positionAt999 = sampleScene(ir, 0.2997).numbers[0]!;
    const estimatedVelocity = (positionAt999 - positionAt998) / 0.0003;
    expect(Math.abs(10 - positionAt999)).toBeLessThan(0.01);
    expect(Math.abs(estimatedVelocity)).toBeLessThan(1);
    expect(sampleScene(ir, 0.3).numbers[0]).toBe(10);
    expect(sampleScene(ir, 0.8).numbers[0]).toBe(10);
  });

  it("samples finite loops by modulo and yoyo time reflection at boundaries", () => {
    const ir = compileScene(`scene loop 10x10 { shape card = rect(x: 0)
      timeline main { loop(2, yoyo) { 0s card : x 0 -> 10 over 1s } }
    }`);

    expect(ir.timelines[0]?.tracks[0]?.keyframes).toHaveLength(1);
    expect(ir.timelines[0]?.loops[0]?.count).toBe(2);
    expect(sampleScene(ir, 0.5).numbers[0]).toBe(5);
    expect(sampleScene(ir, 1).numbers[0]).toBe(10);
    expect(sampleScene(ir, 1.5).numbers[0]).toBe(5);
    expect(sampleScene(ir, 2).numbers[0]).toBe(0);
    expect(sampleScene(ir, 8).numbers[0]).toBe(0);
  });

  it("samples nested loops against the local clock of their parent", () => {
    const ir = compileScene(`scene nested 10x10 { shape card = rect(x: 0, y: 0)
      timeline main {
        loop(2) {
          0s card : x 0 -> 10 over 1s
          loop(2) { 0s card : y 0 -> 1 over 0.25s }
        }
      }
    }`);

    expect(ir.timelines[0]?.loops).toHaveLength(2);
    expect(sampleScene(ir, 0.125).numbers[1]).toBeCloseTo(0.5);
    expect(sampleScene(ir, 0.625).numbers[1]).toBe(1);
    expect(sampleScene(ir, 1.125).numbers[1]).toBeCloseTo(0.5);
    expect(ir.durationSeconds).toBe(2);
  });

  it("supports serializable unbounded loops", () => {
    const ir = compileScene(`scene infinite 10x10 { shape card = rect(x: 0)
      timeline main { loop(infinite) { 0s card : x 0 -> 10 over 1s } }
    }`);

    expect(ir.durationSeconds).toBe("infinite");
    expect(JSON.parse(JSON.stringify(ir)).timelines[0].loops[0].count).toBe("infinite");
    expect(sampleScene(ir, 3.5).numbers[0]).toBe(5);
  });

  it("samples a finite loop nested inside an infinite loop", () => {
    const ir = compileScene(`scene nested-infinite 10x10 { shape card = rect(x: 0, y: 0)
      timeline main {
        loop(infinite) {
          0s card : x 0 -> 10 over 1s
          loop(2, yoyo) { 0s card : y 0 -> 1 over 0.25s }
        }
      }
    }`);

    expect(ir.durationSeconds).toBe("infinite");
    expect(ir.timelines[0]?.loops[1]?.parentId).toBe(ir.timelines[0]?.loops[0]?.id);
    expect(sampleScene(ir, 0.125).numbers[1]).toBeCloseTo(0.5);
    expect(sampleScene(ir, 0.375).numbers[1]).toBeCloseTo(0.5);
    expect(sampleScene(ir, 1.125).numbers[1]).toBeCloseTo(0.5);
  });

  it("uses an explicit finite timeline duration as an infinite-loop playback window", () => {
    const ir = compileScene(`scene export-window 10x10 {
      shape card = rect(x: 0)
      timeline main(duration: 2.5s) {
        loop(infinite) { 0s card : x 0 -> 10 over 1s }
      }
    }`);

    expect(ir.timelines[0]?.durationSeconds).toBe(2.5);
    expect(ir.durationSeconds).toBe(2.5);
    expect(sampleScene(ir, 99).numbers[0]).toBe(5);
  });

  it("preallocates stable typed-array state for reusable frames", () => {
    const sampler = createSceneSampler(makeScene(10));
    const buffer = sampler.createState();
    const numbers = buffer.numbers;
    sampler.sampleInto(0.5, buffer);

    expect(buffer.numbers).toBe(numbers);
    expect(buffer.numbers).toHaveLength(20);
    expect(buffer.numbers[0]).toBe(50);
  });

  it("keeps heap growth negligible over 100,000 samples of 1,000 objects", () => {
    const forceGc = Reflect.get(globalThis, "gc");
    if (typeof forceGc !== "function") {
      throw new Error("Run the runtime allocation test with Node's --expose-gc flag.");
    }
    const builder = scene("allocation", 100, 100);
    const animations = [];
    for (let index = 0; index < 1_000; index += 1) {
      const id = `object${index}`;
      builder.shape(id, { x: 2 });
      const values =
        index === 0
          ? { x: [0, 100] as const, fill: ["#000", "#fff"] as const }
          : { x: [0, 100] as const };
      animations.push(animateAt(absoluteTime(0), id, values, 1));
    }
    builder.timeline("main", animations);
    const sampler = createSceneSampler(builder.compile());
    const state = sampler.createState();
    forceGc();
    const heapBefore = process.memoryUsage().heapUsed;
    for (let index = 0; index < 100_000; index += 1) {
      sampler.sampleInto((index % 1_000) / 1_000, state);
    }
    forceGc();

    expect(process.memoryUsage().heapUsed - heapBefore).toBeLessThan(512 * 1024);
  }, 120_000);

  it("rejects NaN time and an incompatible output buffer", () => {
    const sampler = createSceneSampler(makeScene());
    expect(() => sampler.sample(Number.NaN)).toThrow(/must not be NaN/);
    expect(() => sampler.sampleInto(0, createSceneSampler(makeScene(2)).createState())).toThrow(
      /does not match/,
    );
  });

  it("selects named timelines and reports missing timeline names", () => {
    const ir = compileScene(`scene multi 10x10 { shape card = rect(x: 0)
      timeline first { 0s card : x 0 -> 10 over 1s }
      timeline second { 0s card : x 0 -> 20 over 1s }
    }`);
    expect(sampleScene(ir, 0.5, "second").numbers[0]).toBe(10);
    expect(() => sampleScene(ir, 0, "missing")).toThrow(/does not contain timeline/);
  });

  it("keeps the result independent of random earlier scheduler operations", () => {
    const ir = compileScene(`scene history 100x100 {
      shape card = rect(x: 0, opacity: 1)
      timeline main {
        loop(2, yoyo) {
          0s card : x 0 -> 100 over 1s
          loop(3, yoyo) { 0s card : opacity 0 -> 1 over 0.25s }
        }
      }
    }`);
    const operation = fc.record({
      type: fc.constantFrom("seek", "advance", "reverse", "pause", "play", "speed"),
      value: fc.double({ min: 0, max: 2, noNaN: true }),
    });

    fc.assert(
      fc.property(
        fc.array(operation, { maxLength: 40 }),
        fc.double({ min: 0, max: 2, noNaN: true }),
        (ops, target) => {
          const scheduler = createTimelineScheduler(ir, {
            frameDriver: { requestFrame: () => 1, cancelFrame: () => undefined },
          });
          for (const op of ops) {
            switch (op.type) {
              case "seek":
                scheduler.seek(op.value);
                break;
              case "advance":
                scheduler.advance(op.value);
                break;
              case "reverse":
                scheduler.reverse();
                break;
              case "pause":
                scheduler.pause();
                break;
              case "play":
                scheduler.play();
                break;
              case "speed":
                scheduler.setSpeed(op.value > 0.5 ? 0 : -1);
                break;
            }
          }
          scheduler.seek(target);
          expect(scheduler.state).toEqual(sampleScene(ir, target));
        },
      ),
      { numRuns: 100 },
    );
  });
});

class FakeFrameDriver implements FrameDriver {
  private nextHandle = 1;
  private callback: ((timestampMilliseconds: number) => void) | undefined;

  requestFrame(callback: (timestampMilliseconds: number) => void): number {
    const handle = this.nextHandle++;
    this.callback = callback;
    return handle;
  }

  cancelFrame(_handle: number): void {
    this.callback = undefined;
  }

  tick(timestampMilliseconds: number): void {
    const callback = this.callback;
    this.callback = undefined;
    callback?.(timestampMilliseconds);
  }
}

describe("timeline scheduler", () => {
  it("emits start, labels, loops, update, and completion in deterministic fixed steps", () => {
    const ir = compileScene(`scene events 10x10 { shape card = rect(x: 0)
      timeline main {
        label middle = 0.5s
        loop(2) { 0s card : x 0 -> 10 over 0.25s }
      }
    }`);
    const scheduler = createTimelineScheduler(ir, {
      fixedTimestepSeconds: 0.25,
      frameDriver: { requestFrame: () => 1, cancelFrame: () => undefined },
    });
    const events: string[] = [];
    scheduler.onStart(() => events.push("start"));
    scheduler.onLabel((event) => events.push(`label:${event.name}`));
    scheduler.onLoop((event) => events.push(`loop:${event.iteration}`));
    scheduler.onComplete(() => events.push("complete"));
    scheduler.onUpdate(() => events.push("update"));

    scheduler.play();
    scheduler.step(2);
    scheduler.step(2);

    expect(events).toEqual([
      "start",
      "loop:0",
      "update",
      "label:middle",
      "loop:1",
      "update",
      "complete",
    ]);
    expect(scheduler.isPlaying).toBe(false);
    expect(scheduler.currentTime).toBe(0.5);
  });

  it("supports speed zero, negative speed, reverse, seek, and pause", () => {
    const scheduler = createTimelineScheduler(makeScene(), { fixedTimestepSeconds: 0.25 });
    scheduler.seek(0.75);
    scheduler.setSpeed(0);
    scheduler.advance(0.5);
    expect(scheduler.currentTime).toBe(0.75);

    scheduler.setSpeed(-1);
    scheduler.advance(0.25);
    expect(scheduler.currentTime).toBe(0.5);
    scheduler.reverse();
    scheduler.advance(0.25);
    expect(scheduler.currentTime).toBe(0.75);
    scheduler.pause();
    expect(scheduler.isPlaying).toBe(false);
  });

  it("runs requestAnimationFrame playback using a fixed accumulator", () => {
    const driver = new FakeFrameDriver();
    const scheduler = createTimelineScheduler(makeScene(), {
      frameDriver: driver,
      fixedTimestepSeconds: 0.1,
    });
    scheduler.play();
    driver.tick(0);
    driver.tick(250);

    expect(scheduler.currentTime).toBeCloseTo(0.2);
    scheduler.pause();
  });

  it("can step with deterministic time without requestAnimationFrame", () => {
    const scheduler = createTimelineScheduler(makeScene(), { fixedTimestepSeconds: 0.2 });
    scheduler.step(2);
    expect(scheduler.currentTime).toBeCloseTo(0.4);
    expect(() => createTimelineScheduler(makeScene()).step()).toThrow(
      /Configure fixedTimestepSeconds/,
    );
  });

  it("emits label and loop events when seeking in either direction", () => {
    const ir = compileScene(`scene seek 10x10 { shape card = rect(x: 0)
      timeline main {
        label mark = 0.5s
        loop(3) { 0s card : x 0 -> 1 over 0.25s }
      }
    }`);
    const scheduler = createTimelineScheduler(ir);
    const labels: string[] = [];
    const loops: number[] = [];
    scheduler.onLabel((event) => labels.push(event.name));
    scheduler.onLoop((event) => loops.push(event.iteration));

    scheduler.seek(0.75);
    scheduler.seek(0.25);

    expect(labels).toEqual(["mark", "mark"]);
    expect(loops).toEqual([0, 1, 2, 1, 0]);
  });

  it("emits loop events for nested loops using the parent clock", () => {
    const ir = compileScene(`scene nested-events 10x10 { shape card = rect(x: 0, y: 0)
      timeline main {
        loop(2) {
          0s card : x 0 -> 1 over 1s
          loop(2) { 0s card : y 0 -> 1 over 0.25s }
        }
      }
    }`);
    const scheduler = createTimelineScheduler(ir);
    const events: string[] = [];
    const nestedLoopId = ir.timelines[0]!.loops.find((loop) => loop.parentId !== undefined)!.id;
    scheduler.onLoop((event) => {
      if (event.loopId === nestedLoopId) events.push(`${event.loopId}:${event.iteration}`);
    });

    scheduler.advance(0.25);
    scheduler.advance(0.25);
    scheduler.advance(0.5);
    scheduler.advance(0.25);
    scheduler.advance(0.25);

    expect(events).toHaveLength(4);
    expect(events[0]).toMatch(/:0$/);
    expect(events[1]).toMatch(/:1$/);
    expect(events[2]).toMatch(/:0$/);
    expect(events[3]).toMatch(/:1$/);
  });

  it("reports all nested loop boundaries skipped by a large seek", () => {
    const ir = compileScene(`scene seek-nested 10x10 { shape card = rect(x: 0, y: 0)
      timeline main {
        loop(2) {
          0s card : x 0 -> 1 over 1s
          loop(2) { 0s card : y 0 -> 1 over 0.25s }
        }
      }
    }`);
    const scheduler = createTimelineScheduler(ir);
    const nestedLoopId = ir.timelines[0]!.loops.find((loop) => loop.parentId !== undefined)!.id;
    const times: number[] = [];
    scheduler.onLoop((event) => {
      if (event.loopId === nestedLoopId) times.push(event.timeSeconds);
    });

    scheduler.seek(1.5);

    expect(times).toEqual([0.25, 0.5, 1.25, 1.5]);
  });

  it("freezes requestAnimationFrame playback at zero speed and resumes when speed is restored", () => {
    const driver = new FakeFrameDriver();
    const scheduler = createTimelineScheduler(makeScene(), { frameDriver: driver });
    scheduler.setSpeed(0);
    scheduler.play();
    driver.tick(0);
    expect(scheduler.currentTime).toBe(0);

    scheduler.setSpeed(1);
    driver.tick(100);
    driver.tick(350);
    expect(scheduler.currentTime).toBeCloseTo(0.25);
    scheduler.pause();
  });

  it("completes at the reverse boundary", () => {
    const scheduler = createTimelineScheduler(makeScene(), {
      frameDriver: { requestFrame: () => 1, cancelFrame: () => undefined },
    });
    let completed = 0;
    scheduler.onComplete(() => {
      completed += 1;
    });
    scheduler.seek(0.5);
    scheduler.reverse();
    scheduler.advance(0.5);

    expect(scheduler.currentTime).toBe(0);
    expect(completed).toBe(1);
    expect(scheduler.isPlaying).toBe(false);
  });

  it("allows seeking away from completion and does not leave playback completed", () => {
    const scheduler = createTimelineScheduler(makeScene(), { fixedTimestepSeconds: 0.25 });
    scheduler.seek(1);
    scheduler.seek(0.25);
    scheduler.step();

    expect(scheduler.currentTime).toBe(0.5);
  });

  it("fails explicitly when requestAnimationFrame is unavailable without corrupting play state", () => {
    const scheduler = createTimelineScheduler(makeScene());
    expect(() => scheduler.play()).toThrow(/requestAnimationFrame is unavailable/);
    expect(scheduler.isPlaying).toBe(false);
  });
});
