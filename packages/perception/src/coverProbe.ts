import { z } from "zod";
import { COLLECT_FRAGMENT } from "./collectFragment.js";

/** What lies over an element; null when nothing does (or it is outside the viewport). */
export const CoverSchema = z.object({ role: z.string(), name: z.string() }).nullable();

const BODY = String.raw`
var DIALOG = 'dialog,[role=dialog],[role=alertdialog],[aria-modal=true]';
function topmostAt(x, y) {
  var hit = document.elementFromPoint(x, y);
  while (hit && hit.shadowRoot) {
    var inner = hit.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === hit) break;
    hit = inner;
  }
  return hit;
}
/** The dialog the hit belongs to, else the outermost positioned box, else the hit; never one that also holds el. */
function layerOf(hit) {
  var layer = hit;
  for (var n = hit; n && !isInside(n, el); n = renderedParent(n)) {
    if (n.matches(DIALOG)) return n;
    if (getComputedStyle(n).position !== 'static') layer = n;
  }
  return layer;
}
function firstWords(layer) {
  var heading = layer.querySelector('h1,h2,h3,h4,[role=heading]');
  return norm(heading ? contentText(heading, heading) : '') || norm(contentText(layer, layer));
}
var box = el.getBoundingClientRect();
var x = point ? point.x : box.x + box.width / 2, y = point ? point.y : box.y + box.height / 2;
var hit = topmostAt(x, y);
if (!hit || isInside(el, hit) || isInside(hit, el)) return null;
var label = hit.closest('label');
if (label && el.labels && Array.prototype.indexOf.call(el.labels, label) >= 0) return null;
var layer = layerOf(hit), tag = layer.tagName;
var role = norm(layer.getAttribute('role') || '') || (tag === 'DIALOG' ? 'dialog' : tag === 'IFRAME' ? 'frame' : 'layer');
return { role: role, name: nameOf(layer, 'layer') || firstWords(layer) };
`;

/**
 * Runs on the element; `point` = where to look instead of its middle. Playwright only calls a real
 * function in the page, and this package has no DOM types for one.
 */
export const COVER_PROBE = new Function("el", "point", `${COLLECT_FRAGMENT}${BODY}`) as (
  element: unknown,
  point: { x: number; y: number } | null,
) => unknown;
