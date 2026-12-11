import type { DetectedBox } from "./Detector.js";

export const DEFAULT_THRESHOLD = 0.35;

/** Raw RF-DETR outputs plus the image they refer to. */
export type RawDetections = {
  /** flat [N,4] normalized (cx, cy, w, h) */
  dets: ArrayLike<number>;
  /** flat [N] raw class logits (single class); sigmoid is applied in postprocess */
  logits: ArrayLike<number>;
  /** original image width in pixels */
  width: number;
  /** original image height in pixels */
  height: number;
};

const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));

/** Converts the i-th normalized (cx, cy, w, h) box to a pixel box clamped to the image; null if empty. */
function pixelBox(
  { dets, width, height }: RawDetections,
  i: number,
): Omit<DetectedBox, "confidence"> | null {
  const cx = dets[i * 4] ?? 0;
  const cy = dets[i * 4 + 1] ?? 0;
  const w = dets[i * 4 + 2] ?? 0;
  const h = dets[i * 4 + 3] ?? 0;
  const x1 = Math.max(0, (cx - w / 2) * width);
  const y1 = Math.max(0, (cy - h / 2) * height);
  const x2 = Math.min(width, (cx + w / 2) * width);
  const y2 = Math.min(height, (cy + h / 2) * height);
  if (x2 <= x1 || y2 <= y1) return null;
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/**
 * Turns raw RF-DETR outputs into pixel boxes.
 *
 * @returns boxes with confidence >= threshold, clamped to the image, sorted by
 *          descending confidence. No NMS: DETR is set-based.
 */
export function postprocess(
  raw: RawDetections,
  threshold: number = DEFAULT_THRESHOLD,
): DetectedBox[] {
  const { dets, logits } = raw;
  if (dets.length !== logits.length * 4) {
    throw new Error(`postprocess: dets has ${dets.length} values, expected ${logits.length * 4}`);
  }
  const boxes: DetectedBox[] = [];
  for (let i = 0; i < logits.length; i++) {
    const confidence = sigmoid(logits[i] ?? Number.NEGATIVE_INFINITY);
    if (!(confidence >= threshold)) continue;
    const box = pixelBox(raw, i);
    if (box) boxes.push({ ...box, confidence });
  }
  return boxes.sort((a, b) => b.confidence - a.confidence);
}
