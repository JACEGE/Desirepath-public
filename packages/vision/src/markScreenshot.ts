import sharp from "sharp";
import type { Box, Candidate, MarkedScreenshot } from "@desirepath/core";

export type MarkOptions = {
  /** Screenshot pixels per candidate-box unit (device pixel ratio), default 1. */
  scale?: number;
  /**
   * Longest edge of the returned image (default 1568, the size vision APIs downscale to anyway).
   * A larger capture (high DPR) is shrunk BEFORE the marks are drawn, so the labels keep their
   * pixel size in what the model actually sees instead of being shrunk with the page.
   */
  maxEdge?: number;
  /** Areas (in candidate-box units) painted over before the marks are drawn. */
  cover?: readonly Box[];
};

/** Painted beyond the edge of a covered area, in output pixels: letters stick out, and shrinking blurs. */
const COVER_MARGIN = 4;

const DEFAULT_MAX_EDGE = 1568;
const FONT_SIZE = 16;

const COLORS = ["#e6194b", "#3cb44b", "#0082c8", "#f58231", "#911eb4", "#008080", "#aa6e28"];

function coverRect({ x, y, w, h }: Box, scale: number): string {
  const [left, top] = [x * scale - COVER_MARGIN, y * scale - COVER_MARGIN];
  const [width, height] = [w * scale + 2 * COVER_MARGIN, h * scale + 2 * COVER_MARGIN];
  return `<rect x="${left}" y="${top}" width="${width}" height="${height}" fill="#000"/>`;
}

function svgOverlay(
  drawn: { candidates: readonly Candidate[]; cover: readonly Box[] },
  { width, height }: { width: number; height: number },
  scale: number,
) {
  const { candidates } = drawn;
  const parts = drawn.cover.map((box) => coverRect(box, scale));
  candidates.forEach((c, i) => {
    const color = COLORS[i % COLORS.length] ?? "#e6194b";
    const x = c.box.x * scale;
    const y = c.box.y * scale;
    const w = c.box.w * scale;
    const h = c.box.h * scale;
    const label = String(i + 1);
    const bw = 12 + label.length * 11;
    const bh = FONT_SIZE + 6;
    const bx = Math.min(Math.max(0, x), Math.max(0, width - bw));
    const by = y - bh >= 0 ? y - bh : Math.min(y, height - bh);
    parts.push(
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${color}" stroke-width="2"/>`,
      `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="${color}"/>`,
      `<text x="${bx + bw / 2}" y="${by + FONT_SIZE}" font-family="sans-serif" font-size="${FONT_SIZE}" ` +
        `font-weight="bold" fill="#fff" text-anchor="middle">${label}</text>`,
    );
  });
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${parts.join("")}</svg>`,
  );
}

/**
 * Set-of-marks: draws a numbered box (1-based, in candidate order) per candidate.
 * The output keeps the input's dimensions unless its longest edge exceeds `maxEdge`, in which case
 * it is shrunk proportionally first; `marks` maps number -> candidate id.
 */
export async function markScreenshot(
  png: Uint8Array,
  candidates: readonly Candidate[],
  options: MarkOptions = {},
): Promise<MarkedScreenshot> {
  const { width, height } = await sharp(png).metadata();
  if (!width || !height) throw new Error("markScreenshot: cannot read image dimensions");
  const shrink = Math.min(1, (options.maxEdge ?? DEFAULT_MAX_EDGE) / Math.max(width, height));
  const outW = Math.round(width * shrink);
  const outH = Math.round(height * shrink);
  const overlay = svgOverlay(
    { candidates, cover: options.cover ?? [] },
    { width: outW, height: outH },
    (options.scale ?? 1) * shrink,
  );
  const base = shrink < 1 ? sharp(png).resize(outW, outH) : sharp(png);
  const out = await base
    .composite([{ input: overlay }])
    .png()
    .toBuffer();
  const marks: Record<number, string> = {};
  candidates.forEach((c, i) => {
    marks[i + 1] = c.id;
  });
  return { png: new Uint8Array(out), marks };
}
