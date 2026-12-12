import { CandidateSchema, type Candidate } from "@desirepath/core";
import type { DetectedBox } from "./Detector.js";
import { formatXyLocator } from "./xyLocator.js";

export type BoxesToCandidatesOptions = {
  /** Viewport size in CSS px, used to drop huge boxes. Omit to skip that filter. */
  viewport?: { w: number; h: number };
  /** Drop boxes with width or height below this (default 6). */
  minSize?: number;
  /** Drop boxes covering more than this fraction of the viewport (default 0.6). */
  maxAreaFraction?: number;
  /** Of two boxes with IoU above this, keep the more confident (default 0.8). */
  dedupeIou?: number;
  /** Drop a box lying (almost) entirely inside a kept box when it is at least this fraction of its area (default 0.25). */
  glyphRatio?: number;
};

/** Share of `inner`'s area that lies inside `outer`. */
function containedShare(inner: DetectedBox, outer: DetectedBox): number {
  const w = Math.min(inner.x + inner.w, outer.x + outer.w) - Math.max(inner.x, outer.x);
  const h = Math.min(inner.y + inner.h, outer.y + outer.h) - Math.max(inner.y, outer.y);
  return w <= 0 || h <= 0 ? 0 : (w * h) / (inner.w * inner.h);
}

/**
 * The glyph of a button (an icon, a dot inside a handle) is detected as its own box next to the
 * button. Clicking either does the same, but two stacked marks hide each other's number and
 * confuse the model, so the inner one goes.
 */
function isGlyphOf(inner: DetectedBox, outer: DetectedBox, ratio: number): boolean {
  return (
    inner.w * inner.h < outer.w * outer.h &&
    inner.w * inner.h >= outer.w * outer.h * ratio &&
    containedShare(inner, outer) >= 0.9
  );
}

export function iou(a: DetectedBox, b: DetectedBox): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  return inter / (a.w * a.h + b.w * b.h - inter);
}

/**
 * Boxes (CSS px) -> Candidates: source "vision", role `box.label ?? "unknown"`,
 * name "" (meaning comes from the LLM), actions ["click"], locator `xy=cx,cy`.
 * Filters tiny/huge boxes, greedily dedupes heavy overlaps (by confidence), drops glyph boxes nested in a button box,
 * then orders in reading order (top-to-bottom, left-to-right) and assigns ids
 * "v0", "v1", ...
 */
export function boxesToCandidates(
  boxes: readonly DetectedBox[],
  options: BoxesToCandidatesOptions = {},
): Candidate[] {
  const {
    viewport,
    minSize = 6,
    maxAreaFraction = 0.6,
    dedupeIou = 0.8,
    glyphRatio = 0.25,
  } = options;
  const maxArea = viewport ? viewport.w * viewport.h * maxAreaFraction : Infinity;
  const kept: DetectedBox[] = [];
  const byConfidence = [...boxes].sort((a, b) => b.confidence - a.confidence);
  for (const b of byConfidence) {
    if (b.w < minSize || b.h < minSize || b.w * b.h > maxArea) continue;
    if (kept.some((k) => iou(k, b) > dedupeIou)) continue;
    kept.push(b);
  }
  const outers = kept.filter((b) => !kept.some((o) => o !== b && isGlyphOf(b, o, glyphRatio)));
  kept.splice(0, kept.length, ...outers);
  kept.sort((a, b) => a.y - b.y || a.x - b.x);
  return kept.map((b, i) =>
    CandidateSchema.parse({
      id: `v${i}`,
      role: b.label ?? "unknown",
      name: "",
      actions: ["click"],
      box: { x: b.x, y: b.y, w: b.w, h: b.h },
      source: "vision",
      locator: formatXyLocator(b.x + b.w / 2, b.y + b.h / 2),
    }),
  );
}
