import { describe, expect, it } from "vitest";
import { boxesToCandidates } from "./boxesToCandidates.js";
import { parseXyLocator } from "./xyLocator.js";

describe("boxesToCandidates", () => {
  it("builds vision candidates with xy locators in reading order", () => {
    const c = boxesToCandidates([
      { x: 100, y: 200, w: 40, h: 20, confidence: 0.9 },
      { x: 10, y: 10, w: 30, h: 30, confidence: 0.5 },
    ]);
    expect(c.map((x) => x.id)).toEqual(["v0", "v1"]);
    expect(c[0]).toMatchObject({
      source: "vision",
      role: "unknown",
      name: "",
      actions: ["click"],
      locator: "xy=25,25",
      box: { x: 10, y: 10, w: 30, h: 30 },
    });
    expect(c[1]?.locator).toBe("xy=120,210");
    expect(parseXyLocator("xy=120,210")).toEqual({ x: 120, y: 210 });
    expect(parseXyLocator("role=button")).toBeUndefined();
  });

  it("uses the box label as role when present", () => {
    const c = boxesToCandidates([{ x: 0, y: 0, w: 20, h: 20, confidence: 1, label: "button" }]);
    expect(c[0]?.role).toBe("button");
  });

  it("drops the glyph box nested in a button box, keeps containers and small inner parts", () => {
    const c = boxesToCandidates([
      { x: 213, y: 83, w: 51, h: 51, confidence: 0.9 }, // handle
      { x: 226, y: 93, w: 27, h: 31, confidence: 0.8 }, // its dot: same click, hides the label
      { x: 249, y: 83, w: 414, h: 363, confidence: 0.8 }, // only partly overlaps the handle
      { x: 300, y: 300, w: 200, h: 100, confidence: 0.9 }, // a field ...
      { x: 310, y: 330, w: 10, h: 10, confidence: 0.9 }, // ... with a tiny clear icon (< 25% of it)
    ]);
    expect(c.map((x) => x.locator)).toEqual([
      "xy=239,109",
      "xy=456,265",
      "xy=400,350",
      "xy=315,335",
    ]);
  });

  it("dedupes overlaps keeping the most confident, drops tiny and huge boxes", () => {
    const c = boxesToCandidates(
      [
        { x: 0, y: 0, w: 100, h: 40, confidence: 0.5 },
        { x: 2, y: 1, w: 100, h: 40, confidence: 0.9 },
        { x: 300, y: 300, w: 3, h: 3, confidence: 0.9 },
        { x: 0, y: 0, w: 900, h: 700, confidence: 0.9 },
      ],
      { viewport: { w: 1000, h: 800 } },
    );
    expect(c).toHaveLength(1);
    expect(c[0]?.box.x).toBe(2);
  });
});
