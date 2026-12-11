/**
 * Reachability rules (in-page fragment defining `isExposed(el)` and `isReachable(el)`):
 *
 * - exposed: rendered, `visibility` visible, no `aria-hidden=true` ancestor. This mirrors what
 *   Playwright's role engine matches, and is used to count role+name duplicates.
 * - reachable = exposed AND
 *     - opacity > 0 (self and ancestors), non-zero size
 *     - enabled: not :disabled (incl. disabled fieldset), no aria-disabled=true, not inert
 *     - in the CURRENT viewport: the box is clipped to the viewport (strict, no scrolling is done,
 *       so below-the-fold elements are excluded; left:-9999px elements are excluded)
 *     - not covered: elementFromPoint at the center and at four inset points of the clipped box
 *       hits the element, a descendant, or a label associated with it (any one hit is enough).
 */
export const REACHABILITY_FRAGMENT = String.raw`
function isExposed(el) {
  if (!el.checkVisibility({ visibilityProperty: true })) return false;
  return !el.closest('[aria-hidden="true"]');
}
function hitsElement(el, hit) {
  if (el === hit || el.contains(hit)) return true;
  var label = hit.closest('label');
  return !!(label && el.labels && Array.prototype.indexOf.call(el.labels, label) >= 0);
}
function isReachable(el) {
  if (!el.checkVisibility({ checkOpacity: true, visibilityProperty: true })) return false;
  if (el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true' || el.closest('[inert]')) return false;
  var r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return false;
  var x0 = Math.max(r.left, 0), y0 = Math.max(r.top, 0);
  var x1 = Math.min(r.right, window.innerWidth), y1 = Math.min(r.bottom, window.innerHeight);
  if (x1 - x0 < 1 || y1 - y0 < 1) return false;
  var w = x1 - x0, h = y1 - y0;
  var pts = [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]];
  for (var i = 0; i < pts.length; i++) {
    var hit = document.elementFromPoint(x0 + w * pts[i][0], y0 + h * pts[i][1]);
    if (hit && hitsElement(el, hit)) return true;
  }
  return false;
}
`;
