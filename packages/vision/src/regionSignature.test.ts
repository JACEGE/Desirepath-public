import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { frameSignature, regionSignature } from "./regionSignature.js";

async function image(draw: { left: number; color: string }[]): Promise<Uint8Array> {
  const base = sharp({ create: { width: 100, height: 40, channels: 3, background: "#fff" } });
  const layers = await Promise.all(
    draw.map(async (d) => ({
      left: d.left,
      top: 0,
      input: await sharp({
        create: { width: 20, height: 40, channels: 3, background: d.color },
      })
        .png()
        .toBuffer(),
    })),
  );
  return new Uint8Array(await base.composite(layers).png().toBuffer());
}

describe("regionSignature", () => {
  it("is deterministic, letters only, and tells apart different looks", async () => {
    const plain = await image([]);
    const filled = await image([{ left: 0, color: "#e53935" }]);
    const box = { x: 0, y: 0, w: 40, h: 40 };
    const a = await regionSignature(plain, box);
    expect(a).toMatch(/^[a-p]{8}$/);
    expect(await regionSignature(plain, box)).toBe(a);
    expect(await regionSignature(filled, box)).not.toBe(a);
    // a change outside the region does not matter
    expect(await regionSignature(await image([{ left: 80, color: "#000" }]), box)).toBe(a);
  });

  it("clamps boxes that stick out of the image", async () => {
    const png = await image([]);
    await expect(regionSignature(png, { x: 90, y: 30, w: 50, h: 50 })).resolves.toMatch(
      /^[a-p]{8}$/,
    );
    await expect(regionSignature(png, { x: -10, y: -10, w: 5, h: 5 })).resolves.toMatch(
      /^[a-p]{8}$/,
    );
  });
});

describe("frameSignature", () => {
  it("sees a change outside the detected box that the region signature misses", async () => {
    const plain = await image([]);
    const outside = await image([{ left: 60, color: "#111111" }]);
    const box = { x: 0, y: 0, w: 40, h: 40 };
    expect(await regionSignature(outside, box)).toBe(await regionSignature(plain, box));
    expect(await frameSignature(outside)).not.toBe(await frameSignature(plain));
    expect(await frameSignature(plain)).toBe(await frameSignature(await image([])));
  });
});
