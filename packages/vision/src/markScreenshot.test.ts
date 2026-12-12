import sharp from "sharp";
import { describe, expect, it } from "vitest";
import type { Candidate } from "@desirepath/core";
import { markScreenshot } from "./markScreenshot.js";

const cand = (id: string, { x, y, w, h }: Candidate["box"]): Candidate => ({
  id,
  role: "unknown",
  name: "",
  actions: ["click"],
  box: { x, y, w, h },
  source: "vision",
  locator: `xy=${x + w / 2},${y + h / 2}`,
});

async function pixel(png: Uint8Array, x: number, y: number): Promise<number[]> {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * 3;
  return [data[i] ?? -1, data[i + 1] ?? -1, data[i + 2] ?? -1];
}

describe("markScreenshot", () => {
  it("keeps dimensions, maps marks 1..n to candidate ids and draws on the box edge", async () => {
    const blank = await sharp({
      create: { width: 300, height: 200, channels: 3, background: "#ffffff" },
    })
      .png()
      .toBuffer();
    const cs = [
      cand("v0", { x: 50, y: 60, w: 100, h: 40 }),
      cand("v1", { x: 200, y: 120, w: 60, h: 40 }),
    ];
    const res = await markScreenshot(blank, cs);
    const meta = await sharp(res.png).metadata();
    expect([meta.width, meta.height, meta.format]).toEqual([300, 200, "png"]);
    expect(res.marks).toEqual({ 1: "v0", 2: "v1" });
    // outline pixel on the left edge of box 1 changed, interior stays white
    expect(await pixel(res.png, 50, 80)).not.toEqual([255, 255, 255]);
    expect(await pixel(res.png, 100, 80)).toEqual([255, 255, 255]);
  });

  it("shrinks a high-DPR capture before drawing so labels stay legible", async () => {
    const big = await sharp({
      create: { width: 3136, height: 1568, channels: 3, background: "#ffffff" },
    })
      .png()
      .toBuffer();
    // box in CSS px (scale 2): x=100..200 -> screenshot 200..400 -> marked image 100..200
    const res = await markScreenshot(big, [cand("v0", { x: 100, y: 100, w: 100, h: 40 })], {
      scale: 2,
    });
    const meta = await sharp(res.png).metadata();
    expect([meta.width, meta.height]).toEqual([1568, 784]);
    expect(await pixel(res.png, 100, 120)).not.toEqual([255, 255, 255]);
  });

  it("keeps a standard 1280x720 viewport capture at its size", async () => {
    const shot = await sharp({
      create: { width: 1280, height: 720, channels: 3, background: "#ffffff" },
    })
      .png()
      .toBuffer();
    const meta = await sharp((await markScreenshot(shot, [])).png).metadata();
    expect([meta.width, meta.height]).toEqual([1280, 720]);
  });

  it("works with no candidates", async () => {
    const blank = await sharp({
      create: { width: 10, height: 10, channels: 3, background: "#fff" },
    })
      .png()
      .toBuffer();
    const res = await markScreenshot(blank, []);
    expect(res.marks).toEqual({});
  });
});
