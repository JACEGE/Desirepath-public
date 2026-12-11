import { describe, expect, it } from "vitest";
import { edgeCost } from "./costModel.js";

describe("edgeCost", () => {
  it("is the median when success is certain", () => {
    expect(edgeCost({ medianDurationMs: 300, successRate: 1 })).toBe(300);
  });
  it("adds lambda * -log(successRate)", () => {
    expect(edgeCost({ medianDurationMs: 100, successRate: 0.5 })).toBeCloseTo(
      100 + 2000 * Math.LN2,
    );
    expect(edgeCost({ medianDurationMs: 100, successRate: 0.5 }, { lambda: 0 })).toBe(100);
  });
  it("clamps rate to [epsilon, 1]", () => {
    const zero = edgeCost({ medianDurationMs: 0, successRate: 0 });
    expect(Number.isFinite(zero)).toBe(true);
    expect(zero).toBeCloseTo(2000 * -Math.log(0.01));
    expect(edgeCost({ medianDurationMs: 5, successRate: 7 })).toBe(5);
  });
});
