/**
 * Reachability rules (in-page fragment defining `isExposed(el)` and `reach(el)`):
 *
 * - exposed: rendered, `visibility` visible, no `aria-hidden=true` ancestor. This mirrors what
 *   Playwright's role engine matches, and is used to count role+name duplicates.
 * - reach(el).how is REACH_NO, REACH_NOW or REACH_LATER (`surface` = what a user sees and clicks:
 *   the element, or the label of a styled checkbox/radio, see toggleFragment). An exposed element is considered when it
 *   has opacity > 0, a non-zero size and is enabled (no :disabled, aria-disabled=true, inert).
 *     - REACH_NOW: the part of the box inside the viewport and inside every clipping (overflow)
 *       ancestor is hit by elementFromPoint at the center or one of four inset points (the
 *       element, a descendant or one of its labels).
 *     - REACH_NO: that part is covered by something else (a modal, an overlay, a sticky bar).
 *     - REACH_LATER: nothing of the box is visible but scrolling can bring it into view: it lies
 *       inside the scroll range of the document and of every scrolling ancestor (so the
 *       left:-9999px / top:-40px / hidden-by-overflow kinds of hidden elements stay out), is at
 *       least 3x3 px (under a fixed ancestor only the scroll ranges inside it count) and every clipping ancestor is at least 3x3 px
 *       (a collapsed menu). Whether it is covered once scrolled in is checked at action time.
 * - With an open modal (dialog:modal, aria-modal=true, or a viewport-sized fixed/absolute overlay at
 *   a sample point) a REACH_LATER element must sit inside it; what is behind a dialog is not offered.
 */
export const REACHABILITY_FRAGMENT = String.raw`
var REACH_NO = 0, REACH_NOW = 1, REACH_LATER = 2;
var styleCache = new Map();
function styleOf(n) {
  var s = styleCache.get(n);
  if (!s) { s = getComputedStyle(n); styleCache.set(n, s); }
  return s;
}
function isExposed(el) {
  if (!el.checkVisibility({ visibilityProperty: true }) && !labelOf(el)) return false;
  return !el.closest('[aria-hidden="true"]');
}
function hitsElement(el, hit) {
  if (isInside(el, hit)) return true;
  // Text slotted into a component is reported as a hit on the component itself.
  if (el.getRootNode().host === hit) return true;
  var label = hit.closest('label');
  return !!(label && el.labels && Array.prototype.indexOf.call(el.labels, label) >= 0);
}
function isScrollOverflow(v) { return v === 'auto' || v === 'scroll' || v === 'hidden' || v === 'overlay'; }
/** Ancestors that clip their content (overflow other than visible/clip), innermost first; fixed = a fixed ancestor. */
function clippingAncestors(el) {
  var list = [], fixed = false;
  for (var n = el.parentElement; n && n !== document.documentElement; n = n.parentElement) {
    var cs = styleOf(n);
    if (cs.position === 'fixed') fixed = true;
    if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') list.push(n);
  }
  return { list: list, fixed: fixed };
}
function intersect(a, b) {
  return { l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) };
}
function asBox(r) { return { l: r.left, t: r.top, r: r.right, b: r.bottom }; }
/** The innermost element at a point, inside open shadow roots too. */
function hitAt(x, y) {
  var hit = document.elementFromPoint(x, y);
  while (hit && hit.shadowRoot) {
    var inner = hit.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === hit) break;
    hit = inner;
  }
  return hit;
}
function hitTest(el, g) {
  var w = g.r - g.l, h = g.b - g.t;
  var pts = [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]];
  for (var i = 0; i < pts.length; i++) {
    var hit = hitAt(g.l + w * pts[i][0], g.t + h * pts[i][1]);
    if (hit && hitsElement(el, hit)) return true;
  }
  return false;
}
/**
 * One axis of "scrolling can bring the box into c": a scrollable container (auto/scroll) must have
 * it inside its content range, a hidden/clip one only shows what already lies inside its own box
 * (a carousel's other slides stay out), a visible one clips nothing.
 */
function axisOk(overflow, box, edge, c) {
  if (overflow === 'visible') return true;
  if (overflow === 'hidden' || overflow === 'clip') return box.end > edge.start && box.start < edge.end;
  var pos = box.start - edge.start + c.scroll;
  return pos + (box.end - box.start) > 0 && pos < c.size;
}
function insideScrollRange(box, c, cr) {
  var cs = styleOf(c);
  return axisOk(cs.overflowX, { start: box.l, end: box.r }, { start: cr.left, end: cr.right }, { scroll: c.scrollLeft, size: c.scrollWidth }) &&
    axisOk(cs.overflowY, { start: box.t, end: box.b }, { start: cr.top, end: cr.bottom }, { scroll: c.scrollTop, size: c.scrollHeight });
}
function canScrollTo(r, clips) {
  if (r.width < 3 || r.height < 3) return false;
  var cur = asBox(r);
  for (var i = 0; i < clips.list.length; i++) {
    var c = clips.list[i], cr = c.getBoundingClientRect();
    if (cr.width < 3 || cr.height < 3 || !insideScrollRange(cur, c, cr)) return false;
    cur = asBox(cr);
  }
  if (clips.fixed) return cur.b > 0 && cur.t < window.innerHeight && cur.r > 0 && cur.l < window.innerWidth;
  var doc = document.documentElement;
  if (cur.b + window.scrollY <= 0 || cur.t + window.scrollY >= doc.scrollHeight) return false;
  return cur.r > 0 && cur.l < window.innerWidth;
}
var modalCache;
function modalRoot() {
  if (modalCache !== undefined) return modalCache;
  modalCache = null;
  var dlg = document.querySelector('dialog:modal');
  if (dlg && dlg.checkVisibility()) { modalCache = dlg; return dlg; }
  var am = document.querySelectorAll('[aria-modal="true"]');
  for (var i = 0; i < am.length; i++) if (am[i].checkVisibility()) { modalCache = am[i]; return am[i]; }
  var pts = [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]];
  for (var k = 0; k < pts.length && !modalCache; k++) {
    var hit = document.elementFromPoint(window.innerWidth * pts[k][0], window.innerHeight * pts[k][1]);
    for (var n = hit; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      var pos = styleOf(n).position;
      if (pos !== 'fixed' && pos !== 'absolute' && pos !== 'sticky') continue;
      var r = n.getBoundingClientRect();
      if (r.width >= window.innerWidth * 0.8 && r.height >= window.innerHeight * 0.8) { modalCache = n; break; }
    }
  }
  return modalCache;
}
/** reachBox of a rendered, opaque element; styled toggles are handled by reachToggle. */
function reach(el) {
  if (el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true' || el.closest('[inert]')) return { how: REACH_NO, surface: el };
  if (isToggle(el)) return reachToggle(el);
  return { how: isPainted(el) ? reachBox(el) : REACH_NO, surface: el };
}
function reachBox(el) {
  var r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return REACH_NO;
  var clips = clippingAncestors(el);
  var g = intersect(asBox(r), { l: 0, t: 0, r: window.innerWidth, b: window.innerHeight });
  for (var i = 0; i < clips.list.length; i++) g = intersect(g, asBox(clips.list[i].getBoundingClientRect()));
  if (g.r - g.l >= 1 && g.b - g.t >= 1) return hitTest(el, g) ? REACH_NOW : REACH_NO;
  if (!canScrollTo(r, clips)) return REACH_NO;
  var modal = modalRoot();
  return modal && !isInside(modal, el) ? REACH_NO : REACH_LATER;
}
`;
