import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { compileScene, KineticError } from "./index.js";

describe("scene compiler", () => {
  it("resolves labels and object-end references into absolute keyframe starts", () => {
    const ir = compileScene(`scene hero 100x100 {
      shape card = rect(w: 10, h: 10)
      text title = "Hello" (size: 12)
      timeline main {
        at(card.end + 0.3s) title : opacity 0 -> 1 over 0.4s
        label intro = 0.2s
        intro card : x 0 -> 10 over 0.5s
      }
    }`);
    const timeline = ir.timelines[0]!;
    const titleTrack = timeline.tracks.find((track) => track.objectId === "title")!;
    const cardTrack = timeline.tracks.find((track) => track.objectId === "card")!;

    expect(titleTrack.keyframes[0]?.startSeconds).toBe(1);
    expect(cardTrack.keyframes[0]?.startSeconds).toBe(0.2);
    expect(timeline.labels).toEqual({ intro: 0.2 });
    expect(ir.durationSeconds).toBe(1.4);
    expect(JSON.parse(JSON.stringify(ir))).toEqual(ir);
  });

  it("reports a located suggestion for unsupported color spaces", () => {
    expect(() =>
      compileScene(`scene color-space 10x10 {
        shape card = rect(fill: #000)
        timeline main(colorSpace: oklab) {}
      }`),
    ).toThrowError(
      expect.objectContaining({
        name: "KineticError",
        message: expect.stringContaining('Unknown color space "oklab" (line 3, column 35)'),
        suggestion: "Use srgb or linear-srgb.",
      }),
    );
  });

  it("detects direct and indirect dependency cycles with actionable errors", () => {
    const selfCycle = `scene demo 10x10 { shape card = rect(w: 1, h: 1) timeline main {
      at(card.end + 0.3s) card : x 0 -> 1 over 1s
    } }`;
    const indirectCycle = `scene demo 10x10 {
      shape card = rect(w: 1, h: 1)
      shape title = rect(w: 1, h: 1)
      timeline main {
        at(title.end) card : x 0 -> 1 over 1s
        at(card.end) title : x 0 -> 1 over 1s
      }
    }`;

    expect(() => compileScene(selfCycle)).toThrowError(
      expect.objectContaining({
        name: "KineticError",
        message: expect.stringContaining("card.end depends on itself"),
        suggestion: expect.stringContaining("absolute time"),
      }),
    );
    expect(() => compileScene(indirectCycle)).toThrowError(/Cyclic time reference involving/);
  });

  it("rejects unknown targets, labels, and object time references", () => {
    const unknownTarget = `scene demo 10x10 { timeline main { 0s missing : x 0 -> 1 over 1s } }`;
    const unknownLabel = `scene demo 10x10 { shape card = rect(w: 1, h: 1) timeline main {
      notDeclared card : x 0 -> 1 over 1s
    } }`;
    const unknownBoundary = `scene demo 10x10 { shape card = rect(w: 1, h: 1) timeline main {
      at(missing.end) card : x 0 -> 1 over 1s
    } }`;

    expect(() => compileScene(unknownTarget)).toThrowError(/Unknown animation target "missing"/);
    expect(() => compileScene(unknownLabel)).toThrowError(
      expect.objectContaining({
        name: "KineticError",
        message: expect.stringContaining('Unknown timeline label "notDeclared" (line 2, column 7)'),
      }),
    );
    expect(() => compileScene(unknownBoundary)).toThrowError(
      /Unknown object time reference "missing.end"/,
    );
  });

  it("stores finite loops as metadata without expanding keyframes", () => {
    const ir = compileScene(`scene demo 10x10 {
      shape card = rect(w: 1, h: 1)
      timeline main {
        loop(2, yoyo) { 0s card : x 0 -> 10 over 0.5s }
      }
    }`);
    const frames = ir.timelines[0]?.tracks[0]?.keyframes;

    expect(frames).toEqual([
      {
        startSeconds: 0,
        durationSeconds: 0.5,
        from: 0,
        to: 10,
        easing: { type: "named", name: "linear" },
        order: 0,
        loopId: expect.any(String),
      },
    ]);
    expect(ir.schemaVersion).toBe(4);
    expect(ir.timelines[0]?.loops).toHaveLength(1);
    expect(ir.timelines[0]?.loops[0]).toMatchObject({
      startSeconds: 0,
      durationSeconds: 0.5,
      count: 2,
      yoyo: true,
    });
    expect(ir.durationSeconds).toBe(1);
  });

  it("rejects relative references in loops instead of guessing their duration", () => {
    const invalid = `scene demo 10x10 {
      shape card = rect(w: 1, h: 1)
      shape title = rect(w: 1, h: 1)
      timeline main {
        loop(2) { at(card.end) title : x 0 -> 1 over 0.5s }
      }
    }`;
    expect(() => compileScene(invalid)).toThrowError(
      /Loop duration cannot be determined from a relative time reference/,
    );
  });

  it("allows finite loops inside infinite loops but rejects nested infinite loops", () => {
    const finiteChild = compileScene(`scene nesting 10x10 { shape card = rect(x: 0, y: 0)
      timeline main {
        loop(infinite) {
          0s card : x 0 -> 1 over 1s
          loop(2) { 0s card : y 0 -> 1 over 0.25s }
        }
      }
    }`);
    const infiniteChild = `scene nesting 10x10 { shape card = rect(x: 0)
      timeline main {
        loop(2) {
          0s card : x 0 -> 1 over 1s
          loop(infinite) { 0s card : x 0 -> 1 over 0.25s }
        }
      }
    }`;

    expect(finiteChild.timelines[0]?.loops).toHaveLength(2);
    expect(() => compileScene(infiniteChild)).toThrowError(/Infinite loops cannot be nested/);
  });

  it("requires explicit duration only to bound timelines with an infinite loop", () => {
    expect(() =>
      compileScene(`scene bounded 10x10 { timeline main(duration: 2s) {} }`),
    ).toThrowError(/only valid when the timeline contains an infinite loop/);
  });

  it("compiles arbitrary finite absolute transitions deterministically", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 20 }),
        (start, from, to) => {
          const source = `scene demo 10x10 { shape card = rect(w: 1, h: 1)
            timeline main { ${start}s card : x ${from} -> ${to} over 1s } }`;
          const compiled = compileScene(source);
          const repeated = compileScene(source);
          expect(JSON.stringify(compiled)).toBe(JSON.stringify(repeated));
          expect(compiled.timelines[0]?.tracks[0]?.keyframes[0]?.startSeconds).toBe(start);
        },
      ),
    );
  });
});

describe("compiler input validation", () => {
  it("uses KineticError for malformed compilation references", () => {
    const source = `scene demo 10x10 { shape card = rect(w: 1, h: 1) timeline main {
      at(missing.end) card : x 0 -> 1 over 1s
    } }`;
    try {
      compileScene(source);
      throw new Error("Expected the compiler to reject the unknown reference.");
    } catch (error) {
      expect(error).toBeInstanceOf(KineticError);
    }
  });
});
