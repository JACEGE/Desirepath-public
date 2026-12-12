import type { Box, Candidate } from "@desirepath/core";
import { centerInside } from "@desirepath/perception";

/** A visual box is "the same element" as a DOM one when at least this share of it lies inside it. */
const COVERED_SHARE = 0.5;

function insideShare(inner: Box, outer: Box): number {
  const w = Math.min(inner.x + inner.w, outer.x + outer.w) - Math.max(inner.x, outer.x);
  const h = Math.min(inner.y + inner.h, outer.y + outer.h) - Math.max(inner.y, outer.y);
  const area = inner.w * inner.h;
  return w <= 0 || h <= 0 || area <= 0 ? 0 : (w * h) / area;
}

/**
 * A detected box DOM perception already offers: its center lies in a DOM candidate (the same
 * button), most of it does, or it wraps a DOM candidate's center (a card/form around a control).
 */
export function coveredByDom(box: Box, dom: readonly Candidate[]): boolean {
  return dom.some(
    (c) =>
      centerInside(box, c.box) ||
      centerInside(c.box, box) ||
      insideShare(box, c.box) >= COVERED_SHARE,
  );
}

/** A box that fills (at least this share of) its blind region while holding another box is the region itself. */
const REGION_FILL = 0.85;

function area(b: Box): number {
  return b.w * b.h;
}

/** Drops the box that merely outlines a whole blind region (an iframe's background) around other boxes. */
function withoutRegionOutlines(kept: Candidate[], regions: readonly Box[]): Candidate[] {
  return kept.filter((v) => {
    const region = regions.find((r) => centerInside(v.box, r));
    const outlines = region !== undefined && area(v.box) >= REGION_FILL * area(region);
    return !(outlines && kept.some((o) => o !== v && insideShare(o.box, v.box) >= 0.9));
  });
}

/**
 * The visual candidates worth adding to a DOM candidate list: not covered by a DOM candidate and,
 * when `regions` (blind spots) are given, centered in one of them (and not just the region's own
 * outline). Order and ids are kept.
 */
export function uncoveredVisual(
  visual: readonly Candidate[],
  dom: readonly Candidate[],
  regions?: readonly Box[],
): Candidate[] {
  const kept = visual.filter(
    (v) => !coveredByDom(v.box, dom) && (!regions || regions.some((r) => centerInside(v.box, r))),
  );
  return regions ? withoutRegionOutlines(kept, regions) : kept;
}
