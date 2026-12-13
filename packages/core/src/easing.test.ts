import { describe, expect, it } from "vitest";
import { evaluateEasing, NAMED_EASINGS } from "./index.js";

describe("easing curves", () => {
  it.each(NAMED_EASINGS)("evaluates %s at endpoints and mid-progress", (name) => {
    expect(evaluateEasing({ type: "named", name }, 0)).toBe(0);
    expect(Number.isFinite(evaluateEasing({ type: "named", name }, 0.5))).toBe(true);
    expect(evaluateEasing({ type: "named", name }, 1)).toBe(1);
  });

  it("clamps named easing progress and preserves exact exponential endpoints", () => {
    expect(evaluateEasing({ type: "named", name: "linear" }, -1)).toBe(0);
    expect(evaluateEasing({ type: "named", name: "inExpo" }, 0)).toBe(0);
    expect(evaluateEasing({ type: "named", name: "outExpo" }, 1)).toBe(1);
    expect(evaluateEasing({ type: "named", name: "outCubic" }, 0.5)).toBe(0.875);
  });

  it("evaluates under-, critical-, and over-damped springs analytically", () => {
    const underdamped = evaluateEasing({ type: "spring", stiffness: 100, damping: 8 }, 0.4);
    const critical = evaluateEasing({ type: "spring", stiffness: 100, damping: 20 }, 1);
    const overdamped = evaluateEasing({ type: "spring", stiffness: 100, damping: 30 }, 1, 2);

    expect(evaluateEasing({ type: "spring", stiffness: 100, damping: 8 }, 0, 0.4)).toBe(0);
    expect(Number.isFinite(underdamped)).toBe(true);
    expect(critical).toBeCloseTo(1, 3);
    expect(overdamped).toBeCloseTo(1, 2);
  });
});
