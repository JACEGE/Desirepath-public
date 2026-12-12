import { describe, expect, it } from "vitest";
import type { Candidate } from "@desirepath/core";
import { coveredByDom, uncoveredVisual } from "./uncovered.js";

function cand(id: string, source: "dom" | "vision", box: [number, number, number, number]) {
  const [x, y, w, h] = box;
  return {
    id,
    role: source === "dom" ? "button" : "unknown",
    name: id,
    actions: ["click"],
    box: { x, y, w, h },
    source,
    locator: source === "dom" ? `role=button[name="${id}"]` : `xy=${x + w / 2},${y + h / 2}`,
  } satisfies Candidate;
}

const dom = [cand("c0", "dom", [100, 100, 100, 40]), cand("c1", "dom", [100, 200, 100, 40])];

describe("uncoveredVisual", () => {
  it("drops boxes on a DOM candidate: same element, mostly inside, or wrapping one", () => {
    const same = cand("v0", "vision", [102, 102, 96, 36]);
    const mostlyInside = cand("v1", "vision", [150, 110, 80, 30]); // center (190,125) in c0
    const wrapper = cand("v2", "vision", [60, 60, 300, 240]); // card around both controls
    expect(uncoveredVisual([same, mostlyInside, wrapper], dom)).toEqual([]);
  });

  it("keeps a box away from every DOM candidate, and a barely overlapping neighbour", () => {
    const apart = cand("v0", "vision", [400, 300, 80, 40]);
    const neighbour = cand("v1", "vision", [190, 100, 100, 40]); // 10% inside c0, center outside
    expect(uncoveredVisual([apart, neighbour], dom).map((c) => c.id)).toEqual(["v0", "v1"]);
  });

  it("restricts to blind regions when given", () => {
    const inFrame = cand("v0", "vision", [410, 310, 60, 30]);
    const heading = cand("v1", "vision", [500, 20, 200, 30]);
    const regions = [{ x: 400, y: 300, w: 200, h: 100 }];
    expect(uncoveredVisual([inFrame, heading], dom, regions).map((c) => c.id)).toEqual(["v0"]);
    expect(coveredByDom(inFrame.box, dom)).toBe(false);
  });

  it("drops a box that only outlines its whole blind region around another box", () => {
    const outline = cand("v0", "vision", [400, 300, 200, 100]);
    const button = cand("v1", "vision", [440, 320, 120, 40]);
    const alone = cand("v2", "vision", [700, 300, 100, 60]);
    const regions = [
      { x: 400, y: 300, w: 200, h: 100 },
      { x: 700, y: 300, w: 100, h: 60 },
    ];
    expect(uncoveredVisual([outline, button, alone], dom, regions).map((c) => c.id)).toEqual([
      "v1",
      "v2",
    ]);
  });
});
