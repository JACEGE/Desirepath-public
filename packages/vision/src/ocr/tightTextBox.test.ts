import { describe, expect, it } from "vitest";
import { type Rgb, tightTextBox } from "./tightTextBox.js";

/** A w*h crop of `fill`, with `paint(x, y)` returning a colour to override it. */
function crop(
  w: number,
  h: number,
  fill: [number, number, number],
  paint: (x: number, y: number) => [number, number, number] | undefined,
): Rgb {
  const data = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) data.set(paint(x, y) ?? fill, (y * w + x) * 3);
  }
  return { data, width: w, height: h };
}

const WHITE: [number, number, number] = [255, 255, 255];
const GREEN: [number, number, number] = [27, 158, 75];

describe("tightTextBox", () => {
  it("returns the ink and ignores the control's border", () => {
    const rgb = crop(100, 40, GREEN, (x, y) => {
      if (x === 0 || y === 0 || x === 99 || y === 39) return [0, 60, 0];
      return x >= 30 && x < 70 && y >= 15 && y < 25 ? WHITE : undefined;
    });
    expect(tightTextBox(rgb)).toMatchObject({ left: 30, top: 15, width: 40, height: 10 });
  });

  it("ignores the page showing through rounded corners (colour of the surround)", () => {
    const rgb = crop(100, 40, GREEN, (x, y) => {
      if (x < 3 && y < 3) return WHITE;
      // An anti-aliased pixel is the first of this corner blob in scan order, but the page colour wins.
      if (x >= 97 && y < 3) return x === 97 && y === 0 ? [140, 200, 160] : WHITE;
      return x >= 30 && x < 70 && y >= 15 && y < 25 ? WHITE : undefined;
    });
    expect(tightTextBox(rgb, WHITE)).toMatchObject({ left: 30, width: 40 });
    expect(tightTextBox(rgb)).toMatchObject({ left: 0 }); // without the surround it counts as ink
  });

  it("keeps glyphs touching the top or bottom of a tight crop", () => {
    const rgb = crop(60, 20, WHITE, (x, y) =>
      x < 50 && y > 0 && x % 3 === 0 ? [10, 10, 10] : undefined,
    );
    expect(tightTextBox(rgb, WHITE)).toMatchObject({ left: 3, width: 46, height: 19 });
  });

  it("answers undefined for a blank crop", () => {
    expect(tightTextBox(crop(50, 20, GREEN, () => undefined))).toBeUndefined();
  });
});
