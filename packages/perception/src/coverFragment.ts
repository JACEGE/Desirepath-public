/**
 * In-page fragment: what lies over an element at a point. `coverAt(el, x, y)` returns the element on top
 * there, or null when that is the element itself, belongs to it, or nothing is there (outside the
 * viewport). Uses the collect fragment.
 */
export const COVER_FRAGMENT = String.raw`
var FIELD_TAGS = {INPUT:1,TEXTAREA:1,SELECT:1};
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
/**
 * A drawn part of the field itself, next to it in the page: a floating label, a hint, an icon. It has no
 * control in it and lies within the field's box. Typing needs no click, so it is not in the way.
 */
function isPartOfField(hit, el) {
  if (!FIELD_TAGS[el.tagName] && !el.isContentEditable) return false;
  var part = hit;
  while (renderedParent(part) && !isInside(renderedParent(part), el)) part = renderedParent(part);
  if (part.matches(SELECTOR) || part.querySelector(SELECTOR)) return false;
  var p = part.getBoundingClientRect(), box = el.getBoundingClientRect(), slack = 4;
  return p.left >= box.left - slack && p.right <= box.right + slack && p.top >= box.top - slack && p.bottom <= box.bottom + slack;
}
function belongsTo(el, hit) {
  if (isInside(el, hit)) return true;
  // Text slotted into a component is reported as a hit on the component itself.
  if (el.getRootNode().host === hit) return true;
  var label = hit.closest('label');
  return !!(label && el.labels && Array.prototype.indexOf.call(el.labels, label) >= 0) || isPartOfField(hit, el);
}
function coverAt(el, x, y) {
  var hit = hitAt(x, y);
  return !hit || belongsTo(el, hit) || isInside(hit, el) ? null : hit;
}
`;
