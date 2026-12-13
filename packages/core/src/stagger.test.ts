import { describe, expect, it } from "vitest";
import {
  absoluteTime,
  animateAt,
  compileScene,
  label,
  labelTime,
  scene,
  stagger,
} from "./index.js";

describe("stagger expansion", () => {
  it("binds item targets and offsets label-relative animations", () => {
    const ir = compileScene(`scene demo 100x100 {
      shape first = rect(w: 1, h: 1)
      shape second = rect(w: 1, h: 1)
      timeline main {
        label enter = 0.2s
        stagger([first, second], each: 0.1s) {
          enter item : x 0 -> 10 over 0.3s
        }
      }
    }`);
    const frames = ir.timelines[0]!.tracks.map((track) => ({
      objectId: track.objectId,
      start: track.keyframes[0]!.startSeconds,
    }));

    expect(frames[0]).toEqual({ objectId: "first", start: 0.2 });
    expect(frames[1]?.objectId).toBe("second");
    expect(frames[1]?.start).toBeCloseTo(0.3);
  });

  it("accumulates offsets for nested staggers and resolves nested item references", () => {
    const ir = compileScene(`scene demo 100x100 {
      shape first = rect(w: 1, h: 1)
      shape second = rect(w: 1, h: 1)
      shape shared = rect(w: 1, h: 1)
      timeline main {
        stagger([first, second], each: 0.1s) {
          stagger([item, shared], each: 0.05s) {
            0s item : y 0 -> 1 over 0.2s
          }
        }
      }
    }`);
    const sharedStarts = ir.timelines[0]!.tracks.find(
      (track) => track.objectId === "shared",
    )!.keyframes.map((frame) => frame.startSeconds);

    expect(sharedStarts[0]).toBeCloseTo(0.05);
    expect(sharedStarts[1]).toBeCloseTo(0.15);
    expect(ir.durationSeconds).toBeCloseTo(0.35);
  });

  it("applies stagger offsets to object-boundary references", () => {
    const ir = compileScene(`scene demo 100x100 {
      shape first = rect(w: 1, h: 1)
      shape second = rect(w: 1, h: 1)
      shape follower = rect(w: 1, h: 1)
      timeline main {
        stagger([first, second], each: 0.2s) {
          0s item : x 0 -> 1 over 0.1s
        }
        at(second.end) follower : y 0 -> 1 over 0.1s
      }
    }`);
    const follower = ir.timelines[0]!.tracks.find((track) => track.objectId === "follower");

    expect(follower?.keyframes[0]?.startSeconds).toBeCloseTo(0.3);
  });

  it("matches the typed builder output for a label-relative stagger", () => {
    const source = `scene demo 100x100 {
      shape card = rect(w: 10, h: 10)
      text title = "Hello" (size: 12)
      timeline main {
        label intro = 0.2s
        stagger([card, title], each: 0.05s) {
          intro item : opacity 0 -> 1 over 0.4s
        }
      }
    }`;
    const built = scene("demo", 100, 100)
      .shape("card", { w: 10, h: 10 })
      .text("title", "Hello", { size: 12 })
      .timeline("main", [
        label("intro", absoluteTime(0.2)),
        stagger(["card", "title"], 0.05, [
          animateAt(labelTime("intro"), "item", { opacity: [0, 1] }, 0.4),
        ]),
      ])
      .compile();

    expect(built).toEqual(compileScene(source));
  });

  it("rejects item outside a stagger block with a located fix", () => {
    const source = `scene demo 10x10 { shape card = rect(w: 1, h: 1) timeline main {
      0s item : x 0 -> 1 over 1s
    } }`;
    expect(() => compileScene(source)).toThrowError(
      expect.objectContaining({
        message: expect.stringContaining('"item" can only be used inside a stagger block'),
        suggestion: "Declare a stagger block or use an explicit object name.",
      }),
    );
  });
});
