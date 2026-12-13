import { describe, expect, it } from "vitest";
import { parseColor } from "./color.js";

describe("sRGB color parsing", () => {
  it("expands short hex with optional alpha", () => {
    expect(parseColor("#f08c")).toEqual({
      r: 1,
      g: 0,
      b: 0.5333333333333333,
      a: 0.8,
    });
  });

  it("accepts integer, fractional and percentage RGB syntax", () => {
    expect(parseColor("rgb(255, 0, 0)")).toEqual({ r: 1, g: 0, b: 0, a: 1 });
    expect(parseColor("rgba(0, 0, 255, 50%)")).toEqual({ r: 0, g: 0, b: 1, a: 0.5 });
    expect(parseColor("rgb(50%, 0%, 0%)")?.r).toBe(0.5);
  });

  it("parses named, transparent and case-insensitive colors", () => {
    expect(parseColor("RebeccaPurple")).toEqual({
      r: 102 / 255,
      g: 51 / 255,
      b: 153 / 255,
      a: 1,
    });
    expect(parseColor("transparent")).toEqual({ r: 0, g: 0, b: 0, a: 0 });
  });

  it.each(["not-a-color", "rgb(256,0,0)", "rgba(0,0,0,2)", "#12"])(
    "rejects malformed or out-of-range color %s",
    (value) => {
      expect(parseColor(value)).toBeUndefined();
    },
  );
});
