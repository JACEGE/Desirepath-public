import sharp from "sharp";
import type { Candidate, MarkedScreenshot } from "@desirepath/core";

export type MarkOptions = {
  /** Screenshot pixels per candidate-box unit (device pixel ratio), default 1. */
  scale?: number;
};

const COLORS = ["#e6194b", "#3cb44b", "#0082c8", "#f58231", "#911eb4", "#008080", "#aa6e28"];

function svgOverlay(
  candidates: readonly Candidate[],
  width: number,
  height: number,
  scale: number,
) {
  const parts: string[] = [];
  candidates.forEach((c, i) => {
    const color = COLORS[i % COLORS.length] ?? "#e6194b";
    const x = c.box.x * scale;
    const y = c.box.y * scale;
    const w = c.box.w * scale;
    const h = c.box.h * scale;
    const label = String(i + 1);
    const bw = 10 + label.length * 9;
    const bh = 18;
    const bx = Math.min(Math.max(0, x), Math.max(0, width - bw));
    const by = y - bh >= 0 ? y - bh : Math.min(y, height - bh);
    parts.push(
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${color}" stroke-width="2"/>`,
      `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="${color}"/>`,
      `<text x="${bx + bw / 2}" y="${by + 13}" font-family="sans-serif" font-size="13" ` +
        `font-weight="bold" fill="#fff" text-anchor="middle">${label}</text>`,
    );
  });
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${parts.join("")}</svg>`,
  );
}

/**
 * Set-of-marks: draws a numbered box (1-based, in candidate order) per candidate.
 * Output PNG has the same dimensions as the input; `marks` maps number -> candidate id.
 */
export async function markScreenshot(
  png: Uint8Array,
  candidates: readonly Candidate[],
  options: MarkOptions = {},
): Promise<MarkedScreenshot> {
  const { width, height } = await sharp(png).metadata();
  if (!width || !height) throw new Error("markScreenshot: cannot read image dimensions");
  const overlay = svgOverlay(candidates, width, height, options.scale ?? 1);
  const out = await sharp(png)
    .composite([{ input: overlay }])
    .png()
    .toBuffer();
  const marks: Record<number, string> = {};
  candidates.forEach((c, i) => {
    marks[i + 1] = c.id;
  });
  return { png: new Uint8Array(out), marks };
}
