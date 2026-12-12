import type { Candidate } from "@desirepath/core";
import { confidentText } from "./visibleText.js";

/** DOM text within this distance (CSS px, center to center) is "near" a visual region. */
const NEAR_PX = 220;

function distance(a: Candidate, b: Candidate): number {
  return Math.hypot(
    a.box.x + a.box.w / 2 - (b.box.x + b.box.w / 2),
    a.box.y + a.box.h / 2 - (b.box.y + b.box.h / 2),
  );
}

/**
 * What a text-only model is told about a pixel-detected region. Text a local OCR read confidently
 * in its box: `button-like region "Pay now" at x=..,y=.. size WxH` (the text is page content and,
 * like every name, reaches the model only inside the <page> data section). Otherwise position, size
 * and the closest DOM element's name (the only text we have). Replaces the opaque
 * `region <signature>` name in the text rungs' view only; the stored candidate is untouched.
 */
export function describeVisual(visual: Candidate, dom: readonly Candidate[]): Candidate {
  const { x, y, w, h } = visual.box;
  const at = `x=${Math.round(x + w / 2)},y=${Math.round(y + h / 2)} size ${Math.round(w)}x${Math.round(h)}`;
  const read = confidentText(visual);
  if (read !== undefined) {
    return { ...visual, name: `button-like region ${JSON.stringify(read)} at ${at}` };
  }
  const near = dom
    .filter((c) => c.name !== "" && distance(c, visual) <= NEAR_PX)
    .sort((a, b) => distance(a, visual) - distance(b, visual))[0];
  const text = near ? ` near text ${JSON.stringify(near.name)}` : "";
  return { ...visual, name: `unlabeled clickable region at ${at}${text}` };
}
