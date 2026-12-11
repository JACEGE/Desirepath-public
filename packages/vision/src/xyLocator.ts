/**
 * Vision candidate locator format: `xy=<cx>,<cy>` - the integer CSS-pixel
 * center of the box in viewport coordinates (the screenshot is viewport-only).
 * The Executor clicks it with `page.mouse.click(cx, cy)`.
 */
export type XY = { x: number; y: number };

export function formatXyLocator(x: number, y: number): string {
  return `xy=${Math.round(x)},${Math.round(y)}`;
}

/** Returns the point for an `xy=cx,cy` locator, or undefined if it is not one. */
export function parseXyLocator(locator: string): XY | undefined {
  const m = /^xy=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(locator);
  if (!m) return undefined;
  return { x: Number(m[1]), y: Number(m[2]) };
}
