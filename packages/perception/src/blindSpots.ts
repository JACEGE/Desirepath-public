import { z } from "zod";
import { type Box, BoxSchema, type Candidate, type PageHandle } from "@desirepath/core";

/**
 * Regions where DOM perception is blind by construction: frames (cross-origin content), canvases,
 * custom elements (closed shadow roots hide their insides) and "pointer roots" (a click handler on
 * an element with no role/name: the cursor is the only trace). Pure geometry, no pixels.
 */
const BlindSpotSchema = z.object({
  kind: z.enum(["frame", "canvas", "component", "pointer"]),
  box: BoxSchema,
});
export type BlindSpot = z.infer<typeof BlindSpotSchema>;

const MIN_SIZE = 16;
const MAX_SCANNED = 6000;
const MAX_SPOTS = 60;

const PROBE = String.raw`(function () {
  var MIN = ${MIN_SIZE}, out = [];
  var NATIVE = /^(a|button|input|select|textarea|label|summary|option|html|body)$/;
  function clip(el) {
    var r = el.getBoundingClientRect();
    var x0 = Math.max(0, r.left), y0 = Math.max(0, r.top);
    var x1 = Math.min(innerWidth, r.right), y1 = Math.min(innerHeight, r.bottom);
    if (x1 - x0 < MIN || y1 - y0 < MIN) return null;
    var cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) return null;
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  var all = document.querySelectorAll('*'), n = Math.min(all.length, ${MAX_SCANNED});
  for (var i = 0; i < n && out.length < ${MAX_SPOTS}; i++) {
    var el = all[i], tag = el.tagName.toLowerCase(), kind = null;
    if (/^(iframe|frame|embed|object)$/.test(tag)) kind = 'frame';
    else if (tag === 'canvas') kind = 'canvas';
    else if (tag.indexOf('-') > 0) kind = 'component';
    else if (!NATIVE.test(tag) && el.parentElement && getComputedStyle(el).cursor === 'pointer' &&
             getComputedStyle(el.parentElement).cursor !== 'pointer') kind = 'pointer';
    if (!kind) continue;
    var box = clip(el);
    if (box) out.push({ kind: kind, box: box });
  }
  return out;
})()`;

/** Blind-spot regions of the current viewport; [] when the page cannot be evaluated right now. */
export async function probeBlindSpots(page: PageHandle): Promise<BlindSpot[]> {
  try {
    return z.array(BlindSpotSchema).parse(await page.evaluate(PROBE));
  } catch {
    return [];
  }
}

export function centerInside(inner: Box, outer: Box): boolean {
  const cx = inner.x + inner.w / 2;
  const cy = inner.y + inner.h / 2;
  return cx >= outer.x && cx <= outer.x + outer.w && cy >= outer.y && cy <= outer.y + outer.h;
}

/**
 * The spots DOM perception really missed: one that holds a DOM candidate's center is covered (a link
 * list inside a custom element, a pointer row wrapping a button); the rest is where a pixel
 * detector may add candidates.
 */
export function blindRegions(spots: readonly BlindSpot[], dom: readonly Candidate[]): Box[] {
  return spots
    .filter((s) => !dom.some((c) => centerInside(c.box, s.box) || centerInside(s.box, c.box)))
    .map((s) => s.box);
}
