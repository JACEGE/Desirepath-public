import sharp from "sharp";
import type { Box } from "@desirepath/core";
import { type Color, tightTextBox } from "./tightTextBox.js";

/** Input height of the PP-OCRv5 recognizer. */
export const REC_HEIGHT = 48;
const MAX_WIDTH = 640;
const MIN_WIDTH = 16;
/** Background margin around the text, in text heights. */
const MARGIN = 0.2;
/** Pixels around the box sampled for the colour of the page showing through rounded corners. */
const SURROUND = 2;

export type Crop = { data: Float32Array; width: number };

/** The box clamped to the image; undefined when nothing of it is left. */
function clamp(box: Box, iw: number, ih: number): Region | undefined {
  const left = Math.max(0, Math.floor(box.x));
  const top = Math.max(0, Math.floor(box.y));
  const width = Math.min(iw, Math.ceil(box.x + box.w)) - left;
  const height = Math.min(ih, Math.ceil(box.y + box.h)) - top;
  return width < 4 || height < 4 ? undefined : { left, top, width, height };
}

type Region = { left: number; top: number; width: number; height: number };

/** The four strips (SURROUND px thick) just outside the region, clamped to the image. */
function surround(r: Region, iw: number, ih: number): Region[] {
  const left = Math.max(0, r.left - SURROUND);
  const top = Math.max(0, r.top - SURROUND);
  const right = Math.min(iw, r.left + r.width + SURROUND);
  const bottom = Math.min(ih, r.top + r.height + SURROUND);
  const strips: Region[] = [
    { left, top, width: right - left, height: r.top - top },
    { left, top: r.top + r.height, width: right - left, height: bottom - (r.top + r.height) },
    { left, top: r.top, width: r.left - left, height: r.height },
    { left: r.left + r.width, top: r.top, width: right - (r.left + r.width), height: r.height },
  ];
  return strips.filter((s) => s.width > 0 && s.height > 0);
}

/** Median colour of the pixels just outside the region (what the page looks like around the control). */
async function outsideColor(png: Uint8Array, r: Region): Promise<Color | undefined> {
  const { width: iw = 0, height: ih = 0 } = await sharp(png).metadata();
  const channels: number[][] = [[], [], []];
  for (const strip of surround(r, iw, ih)) {
    const raw = await sharp(png).extract(strip).removeAlpha().raw().toBuffer();
    for (let i = 0; i < raw.length; i++) channels[i % 3]?.push(raw[i] ?? 0);
  }
  const [red, green, blue] = channels.map((v) => v.sort((a, b) => a - b)[v.length >> 1]);
  return red === undefined || green === undefined || blue === undefined
    ? undefined
    : [red, green, blue];
}

/**
 * One region of the screenshot as a recognizer input: the box is cut out, trimmed to the text in
 * it (no text: undefined), scaled to the model height (small crops are upscaled), BGR, normalized to
 * -1..1, planar (CHW).
 */
export async function prepareCrop(png: Uint8Array, box: Box): Promise<Crop | undefined> {
  const { width: iw = 0, height: ih = 0 } = await sharp(png).metadata();
  const region = clamp(box, iw, ih);
  if (!region) return undefined;
  const cut = await sharp(png)
    .extract(region)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = cut.info;
  const tight = tightTextBox({ data: cut.data, width, height }, await outsideColor(png, region));
  if (!tight) return undefined;
  const { fill, ...ink } = tight;
  // Blank margin (the control's own background) so glyphs do not touch the recognizer's input edge.
  const side = Math.max(2, Math.round(ink.height * MARGIN));
  const [r, g, b] = fill.map(Math.round);
  const padded = await sharp(cut.data, { raw: { width, height, channels: 3 } })
    .extract(ink)
    .extend({ top: side, bottom: side, left: side, right: side, background: { r, g, b } })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const target = Math.min(
    MAX_WIDTH,
    Math.max(MIN_WIDTH, Math.round((REC_HEIGHT * padded.info.width) / padded.info.height)),
  );
  const raw = await sharp(padded.data, { raw: { ...padded.info, channels: 3 } })
    .resize(target, REC_HEIGHT, { fit: "fill", kernel: "lanczos3" })
    .raw()
    .toBuffer();
  const plane = target * REC_HEIGHT;
  const data = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    for (let ch = 0; ch < 3; ch++) {
      // raw is RGB; the recognizer was trained on BGR (OpenCV), so channel 0 takes blue.
      data[ch * plane + i] = ((raw[i * 3 + (2 - ch)] ?? 0) / 255 - 0.5) / 0.5;
    }
  }
  return { data, width: target };
}
