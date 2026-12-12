import { createHash } from "node:crypto";
import sharp from "sharp";
import type { Box, Candidate } from "@desirepath/core";

const GRID = 8;
/** 3 bits per RGB channel: tolerant to anti-aliasing noise, sensitive to selection rings and fills. */
const LEVEL_SHIFT = 5;
/** Letters only: fingerprint normalization turns digits into "#", which would drop information. */
const ALPHABET = "abcdefghijklmnop";
const SIGNATURE_LENGTH = 8;

/**
 * Coarse visual fingerprint of a screenshot region: an 8x8 RGB thumbnail, quantized, hashed to 8
 * letters. Deterministic for the same pixels; changes when the element's look changes (selected,
 * checked, filled), which is what tells two canvas states apart.
 * `box` is in screenshot pixels and is clamped to the image.
 */
export async function regionSignature(png: Uint8Array, box: Box, grid = GRID): Promise<string> {
  const { width = 0, height = 0 } = await sharp(png).metadata();
  const left = Math.min(Math.max(0, Math.floor(box.x)), Math.max(0, width - 1));
  const top = Math.min(Math.max(0, Math.floor(box.y)), Math.max(0, height - 1));
  const region = {
    left,
    top,
    width: Math.max(1, Math.min(Math.ceil(box.w), width - left)),
    height: Math.max(1, Math.min(Math.ceil(box.h), height - top)),
  };
  const raw = await sharp(png)
    .extract(region)
    .removeAlpha()
    .resize(grid, grid, { fit: "fill" })
    .raw()
    .toBuffer();
  const quantized = Uint8Array.from(raw, (v) => v >> LEVEL_SHIFT);
  const digest = createHash("sha256").update(quantized).digest();
  return Array.from(digest.subarray(0, SIGNATURE_LENGTH / 2), (b) =>
    [ALPHABET[b >> 4], ALPHABET[b & 15]].join(""),
  ).join("");
}

/**
 * Names vision candidates `region <signature>` (they have no accessible name). The name is what the
 * state fingerprint and replay re-resolution key on, see packages/vision/README.md.
 * `scale` = screenshot pixels per CSS pixel.
 */
export async function nameRegions(
  png: Uint8Array,
  candidates: readonly Candidate[],
  scale: number,
): Promise<Candidate[]> {
  return Promise.all(
    candidates.map(async (c) => {
      const { x, y, w, h } = c.box;
      const sig = await regionSignature(png, {
        x: x * scale,
        y: y * scale,
        w: w * scale,
        h: h * scale,
      });
      return { ...c, name: `region ${sig}` };
    }),
  );
}

const FRAME_GRID = 64;

/**
 * Signature of the WHOLE screenshot (64x64 quantized thumbnail). Region signatures only see the
 * detected boxes; a selection ring drawn just outside a box or an effect between boxes changes
 * pixels but no region, so the loop guard also compares this to know a click did something.
 */
export async function frameSignature(png: Uint8Array): Promise<string> {
  const { width = 1, height = 1 } = await sharp(png).metadata();
  return regionSignature(png, { x: 0, y: 0, w: width, h: height }, FRAME_GRID);
}
