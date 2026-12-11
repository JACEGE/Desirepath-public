/** A detected UI element box in screenshot pixels (top-left origin). */
export type DetectedBox = {
  x: number;
  y: number;
  w: number;
  h: number;
  /** 0..1 */
  confidence: number;
  /** Class label, only set by detectors that output classes; becomes the candidate role. */
  label?: string;
};

/**
 * Class-agnostic UI element detector. The only seam a better model has to
 * implement; everything else in this package works on DetectedBox.
 */
export interface Detector {
  /** Boxes sorted by descending confidence, in the pixel space of `png`. */
  detect(png: Uint8Array, signal: AbortSignal): Promise<DetectedBox[]>;
}
