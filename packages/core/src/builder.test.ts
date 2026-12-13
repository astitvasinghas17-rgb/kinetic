import { describe, expect, it } from "vitest";
import { absoluteTime, animateAt, label, loop, objectEnd, scene } from "./index.js";
import { compileScene } from "./compiler.js";

describe("typed scene builder", () => {
  it("uses the same compiler and produces the same IR as the DSL", () => {
    const source = `scene demo 100x100 {
      shape card = rect(w: 10, h: 10)
      text title = "Hello" (size: 12)
      timeline main {
        label intro = 0s
        0s card : x 0 -> 10 over 0.5s
        at(card.end + 0.3s) title : opacity 0 -> 1 over 0.4s
      }
    }`;
    const built = scene("demo", 100, 100)
      .shape("card", { w: 10, h: 10 })
      .text("title", "Hello", { size: 12 })
      .timeline("main", [
        label("intro", absoluteTime(0)),
        animateAt(absoluteTime(0), "card", { x: [0, 10] }, 0.5),
        animateAt(objectEnd("card", 0.3), "title", { opacity: [0, 1] }, 0.4),
      ])
      .compile();

    expect(built).toEqual(compileScene(source));
  });

  it("supports image objects and explicit infinite-timeline duration in the builder", () => {
    const ir = scene("media", 100, 100)
      .image("logo", "logo.png", 64, 32, { x: 4, fill: "rebeccapurple" })
      .timeline(
        "main",
        [loop("infinite", [animateAt(absoluteTime(0), "logo", { opacity: [0, 1] }, 1)])],
        { durationSeconds: 5 },
      )
      .compile();

    expect(ir.objects[0]).toMatchObject({
      kind: "image",
      src: "logo.png",
      properties: { width: 64, height: 32, x: 4, fill: { r: expect.any(Number) } },
    });
    expect(ir.timelines[0]?.durationSeconds).toBe(5);
  });

  it("uses the same color interpolation mode in DSL and builder IR", () => {
    const source = `scene color-mode 10x10 {
      shape card = rect(fill: #000)
      timeline main(colorSpace: linear-srgb) { 0s card : fill #000 -> #fff over 1s }
    }`;
    const built = scene("color-mode", 10, 10)
      .shape("card", { fill: "#000" })
      .timeline("main", [animateAt(absoluteTime(0), "card", { fill: ["#000", "#fff"] }, 1)], {
        colorSpace: "linear-srgb",
      })
      .compile();

    expect(built).toEqual(compileScene(source));
  });
});
