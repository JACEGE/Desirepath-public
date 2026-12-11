import sharp from "sharp";

const MEAN: readonly number[] = [0.485, 0.456, 0.406];
const STD: readonly number[] = [0.229, 0.224, 0.225];

/**
 * Pure: interleaved RGB bytes (HWC, 3 channels) -> normalized planar CHW float32
 * (value/255, ImageNet mean/std).
 */
export function normalizeRgb(rgb: Uint8Array, size: number): Float32Array {
  const plane = size * size;
  if (rgb.length !== plane * 3) {
    throw new Error(`normalizeRgb: expected ${plane * 3} bytes, got ${rgb.length}`);
  }
  const out = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    for (let c = 0; c < 3; c++) {
      out[c * plane + i] = ((rgb[i * 3 + c] ?? 0) / 255 - (MEAN[c] ?? 0)) / (STD[c] ?? 1);
    }
  }
  return out;
}

export type PreparedImage = {
  /** CHW float32, length 3*size*size */
  tensor: Float32Array;
  /** Original PNG size in pixels. */
  width: number;
  height: number;
};

/** Decodes a PNG, drops alpha, squash-resizes (no letterbox, bilinear) to size x size, normalizes. */
export async function preprocess(png: Uint8Array, size: number): Promise<PreparedImage> {
  const { width, height } = await sharp(png).metadata();
  if (!width || !height) throw new Error("preprocess: cannot read image dimensions");
  const rgb = await sharp(png)
    .removeAlpha()
    .resize(size, size, { fit: "fill", kernel: "linear" })
    .raw()
    .toBuffer();
  return { tensor: normalizeRgb(rgb, size), width, height };
}
