import { describe, expect, it } from "vitest";
import { postprocess } from "./postprocess.js";

const logit = (p: number) => Math.log(p / (1 - p));

describe("postprocess", () => {
  it("maps normalized cxcywh to pixels, filters by threshold, sorts by confidence", () => {
    const dets = [0.5, 0.5, 0.5, 0.2, 0.25, 0.25, 0.1, 0.1, 0.9, 0.9, 0.1, 0.1];
    const logits = [logit(0.6), logit(0.9), logit(0.1)];
    const boxes = postprocess({ dets, logits, width: 1000, height: 500 }, 0.35);
    expect(boxes).toHaveLength(2);
    expect(boxes[0]?.confidence).toBeCloseTo(0.9);
    expect(boxes[0]).toMatchObject({ x: 200, y: 100, w: 100, h: 50 });
    expect(boxes[1]).toMatchObject({ x: 250, y: 200, w: 500, h: 100 });
  });

  it("clamps to the image and drops empty boxes", () => {
    const boxes = postprocess(
      { dets: [0.95, 0.5, 0.2, 2, 1.5, 0.5, 0.1, 0.1], logits: [5, 5], width: 100, height: 100 },
      0.5,
    );
    expect(boxes).toHaveLength(1);
    expect(boxes[0]).toMatchObject({ x: 85, y: 0, w: 15, h: 100 });
  });

  it("rejects mismatched lengths", () => {
    expect(() =>
      postprocess({ dets: [0, 0, 0, 0], logits: [1, 1], width: 10, height: 10 }),
    ).toThrow();
  });
});
