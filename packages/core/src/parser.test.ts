import { describe, expect, it } from "vitest";
import { KineticError, parseScene, tokenize } from "./index.js";

describe("tokenizer", () => {
  it("recognizes compact scene dimensions, colors, arrows, and comments", () => {
    const tokens = tokenize("scene demo 1280x720 { fill: #fff -> #000 } // end");
    expect(tokens.map((token) => token.value)).toEqual([
      "scene",
      "demo",
      "1280",
      "x",
      "720",
      "{",
      "fill",
      ":",
      "#fff",
      "->",
      "#000",
      "}",
      "",
    ]);
  });

  it("reports invalid source characters with a source position and repair hint", () => {
    expect(() => tokenize("scene demo @")).toThrowError(
      expect.objectContaining({
        name: "KineticError",
        message: expect.stringContaining("line 1, column 12"),
        suggestion: "Remove it or replace it with a supported DSL symbol.",
      }),
    );
  });
});

describe("scene parser", () => {
  it("parses object declarations, relative times, labels, spring easing, groups, and loops", () => {
    const scene = parseScene(`scene hero 1280x720 {
      shape card = rect(w: 320, h: 200, radius: 16, fill: #111)
      text title = "Hello" (size: 48, fill: #fff)
      timeline main {
        label intro = 0s
        group entrance {
          intro card : opacity 0 -> 1, y 40 -> 0 over 0.6s ease(outCubic)
          at(card.end + 0.3s) title : scale 1 -> 1.1 over 0.3s ease(spring(stiffness: 180, damping: 14))
        }
        loop(2, yoyo) { 1s card : rotate 0 -> 360 over 1.2s ease(linear) }
      }
    }`);

    expect(scene.name).toBe("hero");
    expect(scene.objects.map((object) => object.id)).toEqual(["card", "title"]);
    expect(scene.timelines[0]?.statements).toHaveLength(3);
  });

  it("parses image declarations, RGB colors, and explicit timeline duration options", () => {
    const parsed = parseScene(`scene media 100x100 {
      image logo = image(src: "logo.png", w: 64, h: 32, x: 4)
      timeline main(duration: 5s) {
        loop(infinite) { 0s logo : opacity 0 -> 1 over 1s }
      }
    }`);

    expect(parsed.objects[0]).toMatchObject({
      id: "logo",
      kind: "image",
      src: "logo.png",
      properties: { w: 64, h: 32, x: 4 },
    });
    expect(parsed.timelines[0]?.durationSeconds).toBe(5);
  });

  it("reports missing time units at the offending source location", () => {
    const invalid = `scene demo 100x100 {
      shape card = rect(w: 10, h: 10)
      timeline main { 0 card : opacity 0 -> 1 over 1s }
    }`;
    expect(() => parseScene(invalid)).toThrowError(
      expect.objectContaining({
        name: "KineticError",
        message: expect.stringContaining('Expected the seconds unit "s" (line 3, column 25)'),
      }),
    );
  });

  it("rejects unknown easing names with a suggested replacement", () => {
    const invalid = `scene demo 100x100 {
      shape card = rect(w: 10, h: 10)
      timeline main { 0s card : opacity 0 -> 1 over 1s ease(fast) }
    }`;
    expect(() => parseScene(invalid)).toThrowError(/Unknown easing "fast".*Use one of:/);
  });

  it("rejects spring easings with missing or non-positive parameters", () => {
    const missing = `scene demo 10x10 { shape card = rect(w: 1, h: 1) timeline main {
      0s card : x 0 -> 1 over 1s ease(spring(stiffness: 10))
    } }`;
    const invalid = `scene demo 10x10 { shape card = rect(w: 1, h: 1) timeline main {
      0s card : x 0 -> 1 over 1s ease(spring(stiffness: 10, damping: 0))
    } }`;
    expect(() => parseScene(missing)).toThrowError(/Spring stiffness and damping are required/);
    expect(() => parseScene(invalid)).toThrowError(/must be positive/);
  });

  it("uses one-based line and column metadata on syntax errors", () => {
    try {
      parseScene("scene demo 10x10 {\n timeline main { 0s card opacity 0 -> 1 over 1s }\n}");
      throw new Error("Expected the parser to reject the missing colon.");
    } catch (error) {
      expect(error).toBeInstanceOf(KineticError);
      expect((error as KineticError).location).toMatchObject({ line: 2, column: 26 });
    }
  });
});
