import { describe, expect, it } from "vitest";
import { normalizeRgb } from "./preprocess.js";

describe("normalizeRgb", () => {
  it("produces planar CHW normalized values", () => {
    const out = normalizeRgb(new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0]), 2);
    expect(out).toHaveLength(12);
    expect(out[0]).toBeCloseTo((1 - 0.485) / 0.229, 4);
    expect(out[1]).toBeCloseTo((0 - 0.485) / 0.229, 4);
    expect(out[4 + 1]).toBeCloseTo((1 - 0.456) / 0.224, 4);
    expect(out[8 + 2]).toBeCloseTo((1 - 0.406) / 0.225, 4);
  });

  it("rejects wrong sizes", () => {
    expect(() => normalizeRgb(new Uint8Array(5), 2)).toThrow();
  });
});
