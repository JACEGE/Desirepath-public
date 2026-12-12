import type { Box } from "@desirepath/core";

/** What a reader made of one region: the text and its mean character probability (0..1). */
export type ReadText = { text: string; confidence: number };

/**
 * Reads the text inside regions of a screenshot. The seam a better OCR implements; everything
 * else works on this interface. Never throws for an unreadable region: it answers empty text.
 */
export interface TextReader {
  /** One result per box, in order. Boxes are in the pixel space of `png`. */
  read(png: Uint8Array, boxes: readonly Box[], signal: AbortSignal): Promise<ReadText[]>;
}
