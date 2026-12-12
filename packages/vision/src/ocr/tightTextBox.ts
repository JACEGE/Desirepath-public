export type Color = readonly [number, number, number];
export type Rgb = { data: Uint8Array; width: number; height: number };
/** The ink's bounding box and the colour of the background around it. */
export type Rect = { left: number; top: number; width: number; height: number; fill: Color };

/** Colour distance (max channel difference) from the background above which a pixel counts as ink. */
const INK = 56;
/** More ink than this share of the crop means the background estimate is wrong (photo, gradient). */
const MAX_INK_SHARE = 0.6;
/** An ink blob at the crop's edge this long (share of the crop side) is the control's border, not a glyph. */
const BORDER_SPAN = 0.6;

type Blob = {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  size: number;
  /** Sides of the crop the blob touches. */
  sides: { left: boolean; right: boolean; top: boolean; bottom: boolean };
  color: Color;
};

const NO_SIDES = { left: false, right: false, top: false, bottom: false };
const distance = (a: Color, b: Color) => Math.max(...a.map((v, i) => Math.abs(v - (b[i] ?? 0))));

/** The dominant colour of the crop (mean of its most frequent 4-bit colour bin): the control's fill. */
function background(rgb: Rgb): [number, number, number] {
  const bins = new Map<number, { n: number; sum: [number, number, number] }>();
  for (let i = 0; i < rgb.width * rgb.height; i++) {
    const [r = 0, g = 0, b = 0] = [rgb.data[i * 3], rgb.data[i * 3 + 1], rgb.data[i * 3 + 2]];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bin = bins.get(key) ?? { n: 0, sum: [0, 0, 0] };
    bin.n += 1;
    bin.sum = [bin.sum[0] + r, bin.sum[1] + g, bin.sum[2] + b];
    bins.set(key, bin);
  }
  const top = [...bins.values()].sort((a, b) => b.n - a.n)[0];
  return top ? [top.sum[0] / top.n, top.sum[1] / top.n, top.sum[2] / top.n] : [0, 0, 0];
}

/** Pixels unlike the background, as a width*height mask. */
function farMask(rgb: Rgb, bg: readonly number[]): Uint8Array {
  const mask = new Uint8Array(rgb.width * rgb.height);
  for (let i = 0; i < mask.length; i++) {
    const far = [0, 1, 2].some((c) => Math.abs((rgb.data[i * 3 + c] ?? 0) - (bg[c] ?? 0)) > INK);
    mask[i] = far ? 1 : 0;
  }
  return mask;
}

/** Grows the 4-connected blob around `start`, clearing it from the mask; its colour is its pixel farthest from the fill. */
function growBlob(rgb: Rgb, mask: Uint8Array, start: number, fill: Color): Blob {
  const { width, height } = rgb;
  const blob: Blob = {
    x0: width,
    y0: height,
    x1: -1,
    y1: -1,
    size: 0,
    sides: NO_SIDES,
    color: fill,
  };
  let farthest = -1;
  const stack = [start];
  mask[start] = 0;
  const visit = (x: number, y: number) => {
    const at = y * width + x;
    if (mask[at] === 1) {
      mask[at] = 0;
      stack.push(at);
    }
  };
  for (let at = stack.pop(); at !== undefined; at = stack.pop()) {
    const [x, y] = [at % width, Math.floor(at / width)];
    blob.x0 = Math.min(blob.x0, x);
    blob.y0 = Math.min(blob.y0, y);
    blob.x1 = Math.max(blob.x1, x);
    blob.y1 = Math.max(blob.y1, y);
    blob.size += 1;
    const pixel: Color = [
      rgb.data[at * 3] ?? 0,
      rgb.data[at * 3 + 1] ?? 0,
      rgb.data[at * 3 + 2] ?? 0,
    ];
    if (distance(pixel, fill) > farthest) {
      farthest = distance(pixel, fill);
      blob.color = pixel;
    }
    if (x > 0) visit(x - 1, y);
    if (x < width - 1) visit(x + 1, y);
    if (y > 0) visit(x, y - 1);
    if (y < height - 1) visit(x, y + 1);
  }
  blob.sides = {
    left: blob.x0 === 0,
    right: blob.x1 === width - 1,
    top: blob.y0 === 0,
    bottom: blob.y1 === height - 1,
  };
  return blob;
}

type FrameContext = { width: number; height: number; fill: Color; outside?: Color };

/** A blob that touches a side and runs along it for most of the crop: the control's border line. */
function isBorderLine(b: Blob, ctx: FrameContext): boolean {
  const { left, right, top, bottom } = b.sides;
  const acrossTop = (top || bottom) && b.x1 - b.x0 + 1 >= BORDER_SPAN * ctx.width;
  const alongSide = (left || right) && b.y1 - b.y0 + 1 >= BORDER_SPAN * ctx.height;
  return acrossTop || alongSide;
}

/**
 * A blob at the edge that has the colour of what lies OUTSIDE the box (the page showing through a
 * rounded corner) while the box itself is filled otherwise.
 */
function showsPage(b: Blob, ctx: FrameContext): boolean {
  const { outside } = ctx;
  const atEdge = Object.values(b.sides).some(Boolean);
  return (
    atEdge &&
    outside !== undefined &&
    distance(ctx.fill, outside) > INK &&
    distance(b.color, outside) <= INK
  );
}

/** The control's own border or rounded corners, as opposed to a glyph touching the edge of a tight crop. */
const isFrame = (b: Blob, ctx: FrameContext): boolean => isBorderLine(b, ctx) || showsPage(b, ctx);

/**
 * The smallest rectangle around the "ink" (pixels unlike the dominant background, minus the control's
 * border; `outside` is the colour just around the box): PP-OCR reads tightly cropped text far better
 * than a whole button with its padding. Undefined when there is no ink (nothing to read) or too much of it (the
 * background cannot be told from the content).
 */
export function tightTextBox(rgb: Rgb, outside?: Color): Rect | undefined {
  const { width, height } = rgb;
  const fill = background(rgb);
  const mask = farMask(rgb, fill);
  const ink: Blob[] = [];
  for (let at = 0; at < mask.length; at++) {
    if (mask[at] !== 1) continue;
    const blob = growBlob(rgb, mask, at, fill);
    if (!isFrame(blob, { width, height, fill, outside })) ink.push(blob);
  }
  const size = ink.reduce((sum, b) => sum + b.size, 0);
  if (ink.length === 0 || size > MAX_INK_SHARE * width * height) return undefined;
  return {
    left: Math.min(...ink.map((b) => b.x0)),
    top: Math.min(...ink.map((b) => b.y0)),
    width: Math.max(...ink.map((b) => b.x1)) - Math.min(...ink.map((b) => b.x0)) + 1,
    height: Math.max(...ink.map((b) => b.y1)) - Math.min(...ink.map((b) => b.y0)) + 1,
    fill,
  };
}
