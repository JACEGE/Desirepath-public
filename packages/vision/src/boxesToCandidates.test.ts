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
