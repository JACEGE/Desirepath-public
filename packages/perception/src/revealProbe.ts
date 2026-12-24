import { z } from "zod";
import { COLLECT_FRAGMENT } from "./collectFragment.js";
import { COVER_FRAGMENT } from "./coverFragment.js";

/**
 * Whether an element can be acted on right away once it is scrolled into view. "ok" = enabled, non-empty,
 * not animating and the topmost thing at its centre, "covered" = something else is on top of it wherever
 * it was scrolled to, "busy" = not ready yet (disabled, empty box, animating, not in view). "label" = a
 * checkbox or radio that cannot be hit itself but has a visible label, which is what the user clicks.
 */
export const RevealSchema = z.enum(["ok", "covered", "busy", "label"]);
export type Reveal = z.infer<typeof RevealSchema>;

const BODY = String.raw`
function scrollTo(where) { el.scrollIntoView({ block: where, inline: where, behavior: 'instant' }); }
function coverNow() {
  var box = el.getBoundingClientRect();
  return coverAt(el, box.x + box.width / 2, box.y + box.height / 2);
}
var view = el.getBoundingClientRect();
var inside = view.top >= 0 && view.left >= 0 && view.bottom <= innerHeight && view.right <= innerWidth;
scrollTo(inside ? 'nearest' : 'center');
if (el.disabled || el.getAttribute('aria-disabled') === 'true') return 'busy';
var cover = coverNow();
if (cover && inside) {
  // Under a bar that stays in place while the page scrolls: in the middle of the view it is free.
  scrollTo('center');
  cover = coverNow();
}
var box = el.getBoundingClientRect();
var hit = hitAt(box.x + box.width / 2, box.y + box.height / 2);
if ((el.type === 'checkbox' || el.type === 'radio') && (hit !== el || box.width < 1)) {
  var drawn = el.labels && el.labels[0];
  if (drawn && drawn.checkVisibility({ visibilityProperty: true })) return 'label';
}
if (box.width < 1 || box.height < 1) return 'busy';
if (cover) return 'covered';
return !hit || el.getAnimations().some(function (a) { return a.playState === 'running'; }) ? 'busy' : 'ok';
`;

/** Runs on the element and scrolls it into view. A real function, see COVER_PROBE. */
export const REVEAL_PROBE = new Function("el", `${COLLECT_FRAGMENT}${COVER_FRAGMENT}${BODY}`) as (
  element: unknown,
) => unknown;
